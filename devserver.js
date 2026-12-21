// devserver.js — manage long-running dev processes (frontend / backend) per workspace.
// Processes are spawned on the Host via ctx.subprocess; the browser only sees
// plain JSON status and log tails. No terminals are used (they are owned by
// sessions), so a dev server keeps running independently of any one session.
import path from 'node:path'
import net from 'node:net'

const MAX_LINES = 2000
const MAX_LINE_LENGTH = 2000
const POLL_MS = 400
const STOP_TIMEOUT_MS = 10000
// How long a service may run without a recognisable port in its logs before the
// UI stops waiting and reports "running, port unknown" instead of pending.
const PORT_UNKNOWN_GRACE_MS = 15000
// How long a captured port may keep refusing connections before the UI stops
// reporting "启动中". Some servers print a port they never actually bind (or
// bind behind another interface), and the process itself is still healthy.
const PORT_PROBE_GRACE_MS = 45000
const ROLES = ['frontend', 'backend']

// Environment that makes spawned dev processes emit UTF-8, matching the UTF-8
// decoding the subprocess reader applies. Java/Maven (Spring Boot) on a Chinese
// Windows otherwise log in the platform encoding (GBK); JAVA_TOOL_OPTIONS
// forces file.encoding to UTF-8 so those logs decode correctly.
function devChildEnv() {
  return {
    LANG: 'en_US.UTF-8',
    LC_ALL: 'en_US.UTF-8',
    JAVA_TOOL_OPTIONS: '-Dfile.encoding=UTF-8',
  }
}

// Frontend dev servers (Vite / webpack-dev-server) print a clickable URL;
// backend servers (Spring Boot / Tomcat / Netty) print a bound port. Capture
// both from log lines so the UI can show a link and the occupied port.
const URL_PATTERN = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)/i
const PORT_PATTERNS = [
  /port\(s\)[:\s]\s*(\d+)/i,
  /initialized with port\s*(\d+)/i,
  /\bon\s+port\s+(\d+)/i,
  /listening\s+on\s+(?:\S*:)?(\d+)/i,
  /started\s+on\s+(?:\S*:)?(\d+)/i,
]

// Dev servers emit ANSI colour escapes. They are stripped here (before endpoint
// capture) because Vite colours the URL itself, e.g. "http://localhost" + ESC +
// ":80", which would otherwise break the URL/port regexes below.
const ANSI_OSC = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g
const ANSI_CSI = /\x1b\[[0-9;?]*[A-Za-z]/g
const ANSI_ESC = /\x1b[@-Z\\-_]/g

function stripAnsi(text) {
  return String(text == null ? '' : text)
    .replace(ANSI_OSC, '')
    .replace(ANSI_CSI, '')
    .replace(ANSI_ESC, '')
}

// A dev server counts as ready once its captured port actually accepts a TCP
// connection. Log-only detection is unreliable: Vite prints the URL before the
// listener is reachable, and some servers print an unrelated port first.
// A dev server may bind only IPv4, only IPv6 (localhost resolving to ::1 on
// Windows), or both, so every loopback address is tried before giving up.
const PROBE_HOSTS = ['127.0.0.1', '::1', 'localhost']

function connectOnce(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = new net.Socket()
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
    try {
      socket.connect({ host, port })
    } catch {
      finish(false)
    }
  })
}

async function probePort(port, timeoutMs = 1200) {
  if (!Number.isFinite(port) || port <= 0) return false
  for (const host of PROBE_HOSTS) {
    if (await connectOnce(host, port, timeoutMs)) return true
  }
  return false
}

function errorMessage(error) {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error)
  return message.slice(0, 1000)
}

// Best-effort extraction of a URL and port from one log line. Values are
// persisted on the entry so later log trimming cannot lose them.
function captureEndpoint(entry, text) {
  if (!entry.url) {
    const match = text.match(URL_PATTERN)
    if (match) {
      entry.url = match[0].replace(/\/+$/, '')
      if (!entry.port && Number.isFinite(Number(match[1]))) entry.port = Number(match[1])
    }
  }
  if (!entry.port) {
    for (const pattern of PORT_PATTERNS) {
      const match = text.match(pattern)
      if (match && Number.isFinite(Number(match[1]))) {
        entry.port = Number(match[1])
        break
      }
    }
  }
  // A frontend dev server that reported only a port still has a usable local
  // URL, so the banner can offer a clickable link instead of staying pending.
  if (!entry.url && entry.port && entry.role === 'frontend') {
    entry.url = `http://localhost:${entry.port}`
  }
}

/**
 * Create a dev-server process manager bound to a Cordis context with
 * `subprocess` injected. Call dispose() during plugin unload to terminate all
 * spawned dev processes.
 */
export function createDevServerManager(ctx) {
  /** @type {Map<string, Map<string, any>>} */
  const registry = new Map()
  let pollTimer = null
  let sequence = 0

  const wsKey = (workspace) => path.resolve(String(workspace || '')).toLowerCase()

  function roleMap(workspace, create = false) {
    const key = wsKey(workspace)
    let map = registry.get(key)
    if (!map && create) {
      map = new Map()
      registry.set(key, map)
    }
    return map || new Map()
  }

  function appendLines(entry, stream, text) {
    for (const raw of stripAnsi(text).split(/\r?\n/)) {
      if (!raw) continue
      captureEndpoint(entry, raw)
      entry.lines.push({
        i: entry.nextIndex++,
        stream,
        text: raw.length > MAX_LINE_LENGTH ? `${raw.slice(0, MAX_LINE_LENGTH)}…` : raw,
        at: new Date().toISOString(),
      })
    }
    if (entry.lines.length > MAX_LINES) {
      const remove = entry.lines.length - MAX_LINES
      entry.lines.splice(0, remove)
      entry.baseIndex += remove
    }
  }

  // Pull everything the collect readers have buffered since the last read.
  function drain(entry) {
    if (!entry || !entry.handle || !entry.handle.collected) return
    for (const stream of ['stdout', 'stderr']) {
      const reader = entry.handle.collected[stream]
      if (!reader || typeof reader.readFrom !== 'function') continue
      let guard = 0
      while (guard++ < 64) {
        const previous = entry.offsets[stream]
        let chunk
        try {
          chunk = reader.readFrom(previous)
        } catch {
          break
        }
        if (!chunk) break
        const next = Number.isFinite(chunk.nextOffset) ? chunk.nextOffset : previous
        const text = typeof chunk.text === 'string' ? chunk.text : ''
        entry.offsets[stream] = next
        if (text) appendLines(entry, stream, text)
        if (!text || next === previous) break
      }
    }
  }

  // Polling drains buffered output and, once a port has been captured, probes
  // it so the UI can distinguish "process started" from "port accepting".
  let probing = false
  function ensurePolling() {
    if (pollTimer) return
    pollTimer = setInterval(() => {
      for (const map of registry.values()) {
        for (const entry of map.values()) {
          if (entry.status === 'running' || entry.status === 'starting') drain(entry)
        }
      }
      if (probing) return
      const pending = []
      for (const map of registry.values()) {
        for (const entry of map.values()) {
          // Keep probing an entry that was released with an unknown port once a
          // port does show up, so the UI can replace "端口未知" with the real one.
          if (entry.ready && !entry.portUnreachable && !(entry.portUnknown && entry.port)) continue
          if (entry.status !== 'running' && entry.status !== 'starting') continue
          if (!entry.port) {
            // No port in the logs (some servers never print one, or print it in
            // an unrecognised form). Do not leave the UI pending forever: after
            // a grace window treat the process as up and flag the unknown port.
            if (Date.now() - entry.startedAtMs >= PORT_UNKNOWN_GRACE_MS) {
              entry.portUnknown = true
              entry.ready = true
              entry.status = 'running'
            }
            continue
          }
          pending.push(entry)
        }
      }
      if (!pending.length) return
      probing = true
      void Promise.all(pending.map(async (entry) => {
        const ok = await probePort(entry.port)
        if (ok) {
          entry.ready = true
          entry.portUnknown = false
          entry.portUnreachable = false
          entry.probeFailedAt = 0
          if (entry.status === 'starting') entry.status = 'running'
          return
        }
        // The process is alive but its advertised port never accepted a
        // connection. Stop showing "启动中" forever once the grace window ends.
        if (!entry.probeFailedAt) entry.probeFailedAt = Date.now()
        if (Date.now() - entry.probeFailedAt >= PORT_PROBE_GRACE_MS) {
          entry.ready = true
          entry.portUnreachable = true
          if (entry.status === 'starting') entry.status = 'running'
        }
      })).finally(() => { probing = false })
    }, POLL_MS)
    if (typeof pollTimer?.unref === 'function') pollTimer.unref()
  }

  function view(entry, since = 0) {
    if (!entry) return null
    const from = Number.isFinite(since) && since > 0 ? since : 0
    return {
      id: entry.id,
      role: entry.role,
      project: entry.project,
      projectPath: entry.projectPath,
      command: entry.command,
      cwd: entry.cwd,
      status: entry.status,
      ready: !!entry.ready,
      portUnknown: !!entry.portUnknown,
      portUnreachable: !!entry.portUnreachable,
      startedAt: entry.startedAt,
      finishedAt: entry.finishedAt,
      exitCode: entry.exitCode,
      exitSignal: entry.exitSignal,
      error: entry.error,
      url: entry.url || '',
      port: entry.port ?? null,
      logBase: entry.baseIndex,
      logNext: entry.nextIndex,
      lines: entry.lines.filter((line) => line.i >= from),
    }
  }

  async function start(workspace, role, spec) {
    if (!ROLES.includes(role)) throw Object.assign(new Error('未知的服务角色。'), { status: 400, code: 'BAD_ROLE' })
    if (!spec || !Array.isArray(spec.argv) || !spec.argv.length) {
      throw Object.assign(new Error('缺少启动命令。'), { status: 400, code: 'NO_COMMAND' })
    }
    const map = roleMap(workspace, true)
    const existing = map.get(role)
    if (existing && (existing.status === 'running' || existing.status === 'starting')) {
      throw Object.assign(new Error('该服务已经在运行，请先停止或重启。'), { status: 409, code: 'SERVICE_RUNNING' })
    }

    const handle = ctx.subprocess.spawn({
      argv: spec.argv,
      cwd: spec.cwd || path.resolve(String(workspace)),
      // The subprocess reader decodes output as UTF-8. Java/Maven on a Chinese
      // Windows otherwise encode log text with the platform encoding (GBK),
      // which shows up as mojibake; force UTF-8 on the child instead.
      env: devChildEnv(),
      stdio: {
        stdin: 'ignore',
        stdout: { maxBytes: 2 * 1024 * 1024 },
        stderr: { maxBytes: 2 * 1024 * 1024 },
      },
      graceMs: 8000,
    })

    const entry = {
      id: `dev-${Date.now().toString(36)}-${(++sequence).toString(36)}`,
      role,
      workspace: path.resolve(String(workspace)),
      project: spec.project || '',
      projectPath: spec.projectPath || '',
      command: spec.command || '',
      cwd: spec.cwd || path.resolve(String(workspace)),
      argv: spec.argv,
      handle,
      status: 'starting',
      ready: false,
      portUnknown: false,
      portUnreachable: false,
      probeFailedAt: 0,
      startedAtMs: Date.now(),
      startedAt: new Date().toISOString(),
      finishedAt: null,
      exitCode: null,
      exitSignal: null,
      error: '',
      url: '',
      port: null,
      offsets: { stdout: 0, stderr: 0 },
      lines: [],
      baseIndex: 0,
      nextIndex: 0,
    }
    map.set(role, entry)
    ensurePolling()
    drain(entry)

    void handle.done.then((outcome) => {
      drain(entry)
      entry.ready = false
      entry.portUnknown = false
      entry.portUnreachable = false
      entry.probeFailedAt = 0
      if (entry.status === 'running' || entry.status === 'starting') {
        entry.status = 'exited'
        entry.finishedAt = new Date().toISOString()
        entry.exitCode = Number.isFinite(outcome?.exitCode) ? outcome.exitCode : null
        entry.exitSignal = outcome?.signal ?? null
      }
    }).catch((error) => {
      drain(entry)
      entry.ready = false
      entry.portUnknown = false
      entry.portUnreachable = false
      entry.probeFailedAt = 0
      entry.status = 'error'
      entry.finishedAt = new Date().toISOString()
      entry.error = errorMessage(error)
    })

    return view(entry)
  }

  async function stop(workspace, role) {
    const entry = roleMap(workspace).get(role)
    if (!entry) return null
    if (entry.status === 'exited' || entry.status === 'stopped' || entry.status === 'error') {
      drain(entry)
      return view(entry)
    }
    try {
      entry.handle.terminate()
    } catch (error) {
      entry.error = errorMessage(error)
    }
    try {
      const outcome = await Promise.race([
        entry.handle.waitForExit(),
        new Promise((resolve) => setTimeout(() => resolve(null), STOP_TIMEOUT_MS)),
      ])
      if (outcome) {
        entry.exitCode = Number.isFinite(outcome.exitCode) ? outcome.exitCode : null
        entry.exitSignal = outcome.signal ?? null
      }
    } catch (error) {
      entry.error = errorMessage(error)
    }
    drain(entry)
    entry.ready = false
    entry.portUnknown = false
    entry.portUnreachable = false
    entry.probeFailedAt = 0
    entry.status = 'stopped'
    entry.finishedAt = new Date().toISOString()
    return view(entry)
  }

  async function restart(workspace, role, spec) {
    await stop(workspace, role)
    return start(workspace, role, spec)
  }

  function state(workspace, since = 0) {
    const map = roleMap(workspace)
    const result = {}
    for (const role of ROLES) result[role] = view(map.get(role), since)
    return result
  }

  // Aggregate all running/starting dev services across workspaces. Used by
  // the overview endpoint so session rows and banners can show status without
  // polling each workspace individually.
  function snapshot() {
    const result = []
    for (const [key, map] of registry.entries()) {
      const services = {}
      for (const role of ROLES) services[role] = view(map.get(role))
      result.push({ workspace: key, services })
    }
    return result
  }

  function dispose() {
    if (pollTimer) {
      clearInterval(pollTimer)
      pollTimer = null
    }
    const all = []
    for (const map of registry.values()) {
      for (const entry of map.values()) {
        if (entry.status === 'running' || entry.status === 'starting') {
          try {
            entry.handle.terminate()
            all.push(entry.handle.waitForExit().catch(() => {}))
          } catch {}
        }
      }
    }
    registry.clear()
    return Promise.allSettled(all)
  }

  return { start, stop, restart, state, snapshot, dispose }
}
