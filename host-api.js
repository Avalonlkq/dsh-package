// release-kit web API — owner-only same-origin bridge for the conversation view.
// All filesystem and subprocess work stays on the Host; the browser only sees JSON.
import path from 'node:path'
import {
  readConfig, updateConfig, resolveToolchain, discoverProjects, describePlan, executePlan,
  suggestDevService, commandToArgv,
} from './core.js'
import { createDevServerManager } from './devserver.js'

export const API_PREFIX = '/api/release-kit'

const MAX_BODY_BYTES = 128 * 1024
const MAX_EVENTS = 250
const MAX_HISTORY = 5
const MAX_MESSAGE_LENGTH = 16_000

class ApiError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > MAX_BODY_BYTES) {
      throw new ApiError(413, 'BODY_TOO_LARGE', '请求内容过大。')
    }
    chunks.push(buffer)
  }
  if (size === 0) return {}
  let value
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ApiError(400, 'INVALID_JSON', '请求内容不是合法的 JSON。')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError(400, 'INVALID_JSON', '请求内容必须是 JSON 对象。')
  }
  return value
}

function errorMessage(error) {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error)
  return message.slice(0, MAX_MESSAGE_LENGTH)
}

function toolchainSummary(tc) {
  if (!tc) return null
  return {
    git: !!tc.git,
    maven: !!tc.maven,
    yarn: !!tc.yarn,
    npm: !!tc.npm,
    zip: !!tc.zip,
    frontend: tc.frontend?.name || null,
    executables: {
      git: tc.git || '', maven: tc.maven || '', yarn: tc.yarn || '',
      npm: tc.npm || '', zip: tc.zip || '', frontend: tc.frontend?.exe || '',
    },
  }
}

function projectSummary(project) {
  return {
    type: project.type,
    name: project.name,
    path: project.relative,
    changed: !!project.changed,
    modules: project.modules || [],
    isAggregator: !!project.isAggregator,
    buildTool: project.buildTool || '',
    buildCmd: project.buildCmd || '',
    buildScript: project.buildScript || '',
    buildScripts: Array.isArray(project.buildScripts) ? project.buildScripts : [],
    devScripts: Array.isArray(project.devScripts) ? project.devScripts : [],
    isSpringBoot: !!project.isSpringBoot,
  }
}

function jobStatus(status) {
  return status
}

function historyEntry(job) {
  return {
    id: job.id,
    status: jobStatus(job.status),
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    packageName: job.result?.packageName || job.plan?.packageName || '',
    outputPath: job.result?.outputPath || job.plan?.outputPath || '',
    skipped: !!job.result?.skipped,
    error: job.error || '',
  }
}

/**
 * Create the Host-side API controller. Call `dispose()` during plugin unload to
 * abort web-started builds; the caller can pass the tracked() helper so unload
 * waits for the subprocess trees to be drained.
 */
export function createReleaseWebApi(ctx, { tracked = (task) => task, hostCtx = ctx } = {}) {
  /** @type {Map<string, any>} */ const jobs = new Map()
  /** @type {Map<string, any>} */ const activeJobs = new Map()
  /** @type {Map<string, any[]>} */ const history = new Map()
  /** @type {Map<string, AbortController>} */ const controllers = new Map()
  const devServer = createDevServerManager(hostCtx)
  let sequence = 0

  const keyOf = (workspace) => path.resolve(workspace).toLowerCase()

  async function workspaceForSession(sessionId) {
    if (typeof sessionId !== 'string' || !sessionId.trim()) {
      throw new ApiError(400, 'SESSION_REQUIRED', '缺少会话标识，请刷新页面后重试。')
    }
    const id = sessionId.trim()
    let live = null
    try {
      live = ctx.agents.get(id)
    } catch {}
    if (live) {
      try {
        // ensure() validates the project and also restores it after a workspace move.
        const workspace = await ctx.workingDirectory.ensure(live)
        if (typeof workspace === 'string' && workspace) return path.resolve(workspace)
      } catch {}
    }

    let observation
    try {
      observation = await ctx.sessionQuery.observeSession(id)
    } catch (error) {
      throw new ApiError(404, 'SESSION_NOT_FOUND', `无法定位会话工作区: ${errorMessage(error)}`)
    }
    try {
      const workspace = observation?.projections?.values?.workingDirectory
        || observation?.header?.cwd
        || ctx.workingDirectory.defaultDirectory
      if (typeof workspace !== 'string' || !workspace) {
        throw new ApiError(404, 'WORKSPACE_NOT_FOUND', '该会话没有可用的工作区目录。')
      }
      return path.resolve(workspace)
    } finally {
      try { observation?.[Symbol.dispose]?.() } catch {}
    }
  }

  function publicJob(job) {
    if (!job) return null
    return {
      id: job.id,
      workspace: job.workspace,
      type: job.type,
      status: jobStatus(job.status),
      stage: job.stage,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      plan: job.plan,
      result: job.result,
      error: job.error,
      events: job.events,
      force: !!job.force,
    }
  }

  function pushEvent(job, event) {
    job.events.push({
      at: event.at || new Date().toISOString(),
      stage: event.stage || job.stage,
      level: event.level || 'info',
      message: errorMessage(event.message || ''),
      ...(event.project ? { project: event.project } : {}),
    })
    if (job.events.length > MAX_EVENTS) job.events.splice(0, job.events.length - MAX_EVENTS)
  }

  function finishJob(job, key) {
    job.finishedAt = new Date().toISOString()
    controllers.delete(job.id)
    if (activeJobs.get(key) === job) activeJobs.delete(key)
    const entries = history.get(key) || []
    entries.unshift(historyEntry(job))
    history.set(key, entries.slice(0, MAX_HISTORY))
  }

  async function runBuild(job, workspace, controller, since, force = false) {
    try {
      job.stage = 'planning'
      pushEvent(job, { stage: 'planning', message: '正在扫描工程与 Git 改动，生成打包计划…' })
      const plan = await describePlan(ctx, {
        workspace, since: since || undefined, force: !!force, signal: controller.signal,
      })
      job.plan = plan
      const changed = plan.changedModules.length
      const sqlCount = plan.sqlFiles.length
      pushEvent(job, {
        stage: 'planning', level: 'info',
        message: force
          ? `强制打包模式：忽略 Git 改动，打包全部 ${changed} 个工程与 ${sqlCount} 个 SQL 文件；输出到 ${plan.outputPath}`
          : changed === 0 && sqlCount === 0
          ? '未检测到需要打包的改动。'
          : `打包计划已生成：${changed} 个改动模块、${sqlCount} 个 SQL 文件；将输出到 ${plan.outputPath}`,
      })
      job.stage = 'building'
      const result = await executePlan(ctx, {
        planId: plan.planId,
        signal: controller.signal,
        onProgress: (event) => pushEvent(job, event),
      })
      job.result = result
      job.status = 'success'
      job.stage = result?.skipped ? 'skipped' : 'done'
      if (result?.skipped && !job.events.some((event) => event.stage === 'done')) {
        pushEvent(job, { stage: 'done', level: 'success', message: result.reason || '没有检测到需要打包的改动。' })
      }
    } catch (error) {
      const aborted = controller.signal.aborted || error?.name === 'AbortError'
      job.status = aborted ? 'cancelled' : 'failed'
      job.stage = aborted ? 'cancelled' : 'failed'
      job.error = aborted ? '打包已取消。' : errorMessage(error)
      pushEvent(job, { stage: job.stage, level: aborted ? 'info' : 'error', message: job.error })
    } finally {
      finishJob(job, keyOf(workspace))
    }
  }

  function startBuild(workspace, since, force = false) {
    const key = keyOf(workspace)
    if (activeJobs.has(key)) {
      throw new ApiError(409, 'BUILD_RUNNING', '当前工作区已有打包任务正在运行，请等待完成或先取消。')
    }
    const job = {
      id: `release-${Date.now().toString(36)}-${(++sequence).toString(36)}`,
      workspace,
      type: 'build',
      force: !!force,
      status: 'running',
      stage: 'queued',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      plan: null,
      result: null,
      error: null,
      events: [],
    }
    const controller = new AbortController()
    activeJobs.set(key, job)
    jobs.set(key, job)
    controllers.set(job.id, controller)
    pushEvent(job, { stage: 'queued', message: force ? '强制打包任务已启动（打包全部工程）。' : '打包任务已启动。' })
    void tracked(runBuild(job, workspace, controller, since, force))
    return job
  }

  async function handleState(workspace) {
    const config = await readConfig(ctx, { workspace })
    let toolchain = null
    let toolchainError = ''
    try {
      toolchain = toolchainSummary(await resolveToolchain(ctx, config))
    } catch (error) {
      toolchainError = errorMessage(error)
    }
    const key = keyOf(workspace)
    return {
      workspace,
      config,
      toolchain,
      toolchainError,
      job: publicJob(jobs.get(key) || null),
      history: history.get(key) || [],
    }
  }

  async function handleScan(workspace) {
    const config = await readConfig(ctx, { workspace })
    const tc = await resolveToolchain(ctx, config)
    const projects = await discoverProjects(workspace, config)
    return {
      toolchain: toolchainSummary(tc),
      projects: projects.map(projectSummary),
      outputDir: config.outputDir,
      scannedAt: new Date().toISOString(),
    }
  }

  async function handlePlan(workspace, since, force = false) {
    return { plan: await describePlan(ctx, { workspace, since: since || undefined, force: !!force }) }
  }

  async function resolveDevSpec(workspace, role, body) {
    const config = await readConfig(ctx, { workspace })
    const tc = await resolveToolchain(ctx, config)
    const projects = await discoverProjects(workspace, config)
    const suggestion = suggestDevService(role, projects, config, tc)
    const selected = (config.devServices && config.devServices[role]) || {}
    const bodyProject = typeof body?.project === 'string' ? body.project.trim() : ''
    const bodyCommand = typeof body?.command === 'string' ? body.command.trim() : ''
    const projectRel = bodyProject || selected.project || suggestion?.project?.relative || ''
    const command = bodyCommand || selected.command || suggestion?.command || ''
    if (!command) {
      throw new ApiError(400, 'NO_DEV_COMMAND', '未找到可用的启动命令，请在卡片中填写后再启动。')
    }
    const project = projects.find((item) => item.relative === projectRel) || suggestion?.project || null
    return {
      project: projectRel,
      projectPath: project?.relative || '',
      projectName: project?.name || '',
      command,
      cwd: project?.dir || path.resolve(workspace),
      argv: commandToArgv(command, tc),
    }
  }

  async function handleDevState(workspace, since) {
    const config = await readConfig(ctx, { workspace })
    let tc = null
    let toolchainError = ''
    try {
      tc = await resolveToolchain(ctx, config)
    } catch (error) {
      toolchainError = errorMessage(error)
    }
    let projects = []
    try {
      projects = await discoverProjects(workspace, config)
    } catch (error) {
      toolchainError = toolchainError || errorMessage(error)
    }
    const suggestions = {}
    for (const role of ['frontend', 'backend']) {
      const suggestion = suggestDevService(role, projects, config, tc)
      suggestions[role] = suggestion
        ? {
          project: suggestion.project.relative,
          projectName: suggestion.project.name,
          command: suggestion.command,
          source: suggestion.source,
        }
        : null
    }
    const candidates = {
      frontend: projects.filter((p) => p.type === 'vue' || p.type === 'react').map(projectSummary),
      backend: projects.filter((p) => p.type === 'maven').map(projectSummary),
    }
    return {
      workspace,
      config: config.devServices,
      suggestions,
      candidates,
      toolchain: toolchainSummary(tc),
      toolchainError,
      services: devServer.state(workspace, since),
      polledAt: new Date().toISOString(),
    }
  }

  function compactService(view) {
    if (!view) return null
    return {
      role: view.role,
      project: view.project,
      projectPath: view.projectPath,
      status: view.status,
      ready: !!view.ready,
      portUnknown: !!view.portUnknown,
      portUnreachable: !!view.portUnreachable,
      url: view.url || '',
      port: view.port ?? null,
    }
  }

  function overviewForWorkspace(workspace) {
    const key = keyOf(workspace)
    const state = devServer.state(workspace, 0)
    const services = {
      frontend: compactService(state.frontend),
      backend: compactService(state.backend),
    }
    const job = activeJobs.get(key) || null
    const build = job ? { id: job.id, status: job.status, stage: job.stage, force: !!job.force } : null
    const active = ['frontend', 'backend'].some((role) => {
      const service = services[role]
      return service && (service.status === 'running' || service.status === 'starting')
    }) || !!build
    return { workspace, key, services, build, active }
  }

  // Lightweight status used by the composer banner and the session-row badge.
  // With a sessionId it resolves that session's workspace server-side; without
  // one it aggregates every workspace known to the dev manager or build tracker.
  async function handleOverview(sessionId) {
    if (sessionId) {
      const workspace = await workspaceForSession(sessionId)
      return { ...overviewForWorkspace(workspace), polledAt: new Date().toISOString() }
    }
    const keys = new Set()
    for (const item of devServer.snapshot()) keys.add(item.workspace)
    for (const key of activeJobs.keys()) keys.add(key)
    const workspaces = []
    for (const key of keys) workspaces.push(overviewForWorkspace(key))
    return { workspaces, polledAt: new Date().toISOString() }
  }

  async function handleDevCommand(workspace, body) {
    const services = body && typeof body === 'object' ? body : {}
    const patch = { devServices: {} }
    for (const role of ['frontend', 'backend']) {
      const entry = services[role]
      if (!entry || typeof entry !== 'object') continue
      const value = {}
      if (typeof entry.project === 'string') value.project = entry.project.trim()
      if (typeof entry.command === 'string') value.command = entry.command.trim()
      patch.devServices[role] = value
    }
    const config = await updateConfig(ctx, { workspace, patch })
    return { config: config.devServices }
  }

  async function handleDevAction(workspace, role, action, body) {
    if (role !== 'frontend' && role !== 'backend') {
      throw new ApiError(400, 'BAD_ROLE', '未知的服务角色。')
    }
    if (action === 'stop') return { service: await devServer.stop(workspace, role) }
    const spec = await resolveDevSpec(workspace, role, body)
    if (action === 'start') return { service: await devServer.start(workspace, role, spec) }
    if (action === 'restart') return { service: await devServer.restart(workspace, role, spec) }
    throw new ApiError(400, 'BAD_ACTION', '未知的服务操作。')
  }

  async function handleDevAll(workspace, action, body) {
    const results = {}
    for (const role of ['frontend', 'backend']) {
      const roleBody = body && typeof body[role] === 'object' ? body[role] : {}
      try {
        if (action === 'stop') {
          results[role] = { service: await devServer.stop(workspace, role) }
        } else {
          const spec = await resolveDevSpec(workspace, role, roleBody)
          results[role] = action === 'restart'
            ? { service: await devServer.restart(workspace, role, spec) }
            : { service: await devServer.start(workspace, role, spec) }
        }
      } catch (error) {
        results[role] = { service: devServer.state(workspace)[role], error: errorMessage(error) }
      }
    }
    return { results }
  }

  async function route(req, res) {
    const url = new URL(String(req.url), 'http://localhost')
    let route = url.pathname.slice(API_PREFIX.length) || '/'
    if (route.length > 1 && route.endsWith('/')) route = route.slice(0, -1)

    if (req.method === 'GET') {
      if (route === '/state') {
        const workspace = await workspaceForSession(url.searchParams.get('sessionId'))
        return sendJson(res, 200, { ok: true, ...(await handleState(workspace)) })
      }
      if (route === '/job') {
        const workspace = await workspaceForSession(url.searchParams.get('sessionId'))
        const key = keyOf(workspace)
        return sendJson(res, 200, {
          ok: true, workspace, job: publicJob(jobs.get(key) || null), history: history.get(key) || [],
        })
      }
      if (route === '/devserver/state') {
        const workspace = await workspaceForSession(url.searchParams.get('sessionId'))
        const since = Number.parseInt(url.searchParams.get('since') || '0', 10)
        return sendJson(res, 200, { ok: true, ...(await handleDevState(workspace, since)) })
      }
      if (route === '/overview') {
        return sendJson(res, 200, { ok: true, ...(await handleOverview(url.searchParams.get('sessionId'))) })
      }
      throw new ApiError(404, 'NOT_FOUND', '未知的接口。')
    }

    if (req.method !== 'POST') throw new ApiError(405, 'METHOD_NOT_ALLOWED', '仅支持 GET / POST。')
    const essence = String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase()
    if (essence !== 'application/json') {
      throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'content-type 必须是 application/json。')
    }
    const body = await readJsonBody(req)
    const workspace = await workspaceForSession(body.sessionId)

    if (route === '/config') {
      const patch = body.config && typeof body.config === 'object' ? body.config : body
      const { sessionId: _sessionId, config: _config, ...patchOnly } = patch
      const config = await updateConfig(ctx, { workspace, patch: patchOnly })
      return sendJson(res, 200, { ok: true, config })
    }
    if (route === '/scan') {
      return sendJson(res, 200, { ok: true, ...(await handleScan(workspace)) })
    }
    if (route === '/plan') {
      const force = body.force === true
      return sendJson(res, 200, {
        ok: true,
        ...(await handlePlan(workspace, typeof body.since === 'string' ? body.since.trim() : '', force)),
      })
    }
    if (route === '/build') {
      const since = typeof body.since === 'string' ? body.since.trim() : ''
      const force = body.force === true
      return sendJson(res, 200, { ok: true, job: publicJob(startBuild(workspace, since, force)) })
    }
    if (route === '/cancel') {
      const key = keyOf(workspace)
      const active = activeJobs.get(key)
      const controller = active ? controllers.get(active.id) : null
      if (!active || !controller) return sendJson(res, 200, { ok: true, canceled: false, job: publicJob(jobs.get(key) || null) })
      controller.abort()
      return sendJson(res, 200, { ok: true, canceled: true, job: publicJob(active) })
    }
    if (route === '/devserver/command') {
      return sendJson(res, 200, { ok: true, ...(await handleDevCommand(workspace, body)) })
    }
    if (route === '/devserver/start' || route === '/devserver/stop' || route === '/devserver/restart') {
      const action = route.split('/').pop()
      return sendJson(res, 200, { ok: true, ...(await handleDevAction(workspace, body.role, action, body)) })
    }
    if (route === '/devserver/start-all' || route === '/devserver/stop-all' || route === '/devserver/restart-all') {
      const action = route.split('/').pop().replace(/-all$/, '')
      return sendJson(res, 200, { ok: true, ...(await handleDevAll(workspace, action, body)) })
    }
    throw new ApiError(404, 'NOT_FOUND', '未知的接口。')
  }

  const handler = async (req, res, peer) => {
    if (peer?.principal?.kind !== 'owner') {
      sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: '仅限本机所有者访问。' })
      return
    }
    try {
      await route(req, res)
    } catch (error) {
      if (error instanceof ApiError) {
        sendJson(res, error.status, { ok: false, code: error.code, message: error.message })
      } else {
        sendJson(res, 500, { ok: false, code: 'INTERNAL_ERROR', message: errorMessage(error) })
      }
    }
  }

  const dispose = () => {
    for (const controller of controllers.values()) {
      try { controller.abort() } catch {}
    }
    void devServer.dispose()
  }

  const register = () => ctx.webServer.register({
    kind: 'prefix',
    path: API_PREFIX,
    auth: 'required',
    handler,
  })

  return { register, dispose, handler }
}
