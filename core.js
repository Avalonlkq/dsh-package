// release-kit core — workspace project detection, git change analysis, build & patch packaging.
// Runtime dependencies: node: builtins only. All executables resolved via ctx.subprocess.
import { promises as fs } from 'node:fs'
import fsSync from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'

const DATA_DIR = path.join('ai-plan', 'release-kit')
const CONFIG_FILE = 'config.json'
const STATE_FILE = 'state.json'

// Older builds shipped one user's Windows path as the default. Recognise it so
// a previously saved config can be migrated to the current user's Downloads.
const LEGACY_OUTPUT_DIR = 'C:\\Users\\CageLee\\Downloads'

// Resolve the current logged-in user's Downloads directory.
// Windows / macOS use ~/Downloads; on Linux we honour XDG_DOWNLOAD_DIR from
// ~/.config/user-dirs.dirs (it may be localised, e.g. ~/下载) before falling
// back to ~/Downloads.
export function defaultOutputDir() {
  const home = os.homedir() || process.cwd()
  if (process.platform === 'linux') {
    try {
      const raw = fsSync.readFileSync(path.join(home, '.config', 'user-dirs.dirs'), 'utf8')
      const match = raw.match(/^\s*XDG_DOWNLOAD_DIR\s*=\s*"([^"]+)"/m)
      let value = ((match && match[1]) || '').trim()
      if (value) {
        value = value.replace(/^\$HOME\b/, home).replace(/^~(?=[\\/]|$)/, home)
        if (path.isAbsolute(value)) return value
      }
    } catch {}
  }
  return path.join(home, 'Downloads')
}

export const DEFAULT_CONFIG = {
  outputDir: defaultOutputDir(),
  nameTemplate: '{project}-patch-{date}',
  projectName: '',
  scanDepth: 6,
  baselineRef: '',
  toolPaths: { maven: '', yarn: '', npm: '', git: '', zip: '' },
  backendCommand: 'clean package -DskipTests -T 1C',
  frontendBuildScript: 'build',
  // Per-project override: { "<project relative path>": "<npm script name>" }.
  frontendBuildScripts: {},
  // Per-role dev service selection & command. Empty project/command means the
  // value auto-detected from the workspace (package.json / pom.xml) is used.
  devServices: {
    frontend: { project: '', command: '' },
    backend: { project: '', command: '' },
  },
}

const plans = new Map()

export function workspaceFor(ctx, agent) {
  try {
    if (agent && agent.session) return ctx.workingDirectory.get(agent.session)
  } catch {}
  return ctx.workingDirectory.defaultDirectory
}

const CONFIG_STRING_FIELDS = [
  'outputDir', 'nameTemplate', 'projectName', 'baselineRef', 'backendCommand', 'frontendBuildScript',
]
const CONFIG_REQUIRED_FIELDS = new Set(['outputDir', 'nameTemplate', 'backendCommand', 'frontendBuildScript'])
const TOOL_PATH_FIELDS = ['maven', 'yarn', 'npm', 'git', 'zip']
const CONFIG_FIELDS = new Set([...CONFIG_STRING_FIELDS, 'scanDepth', 'toolPaths', 'frontendBuildScripts', 'devServices'])

// Validate and normalize a partial config patch. Keeping this in core makes the
// Agent tool and the visual settings panel share the same rules.
export function normalizeConfigPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error('配置修改必须是一个对象。')
  }
  const normalized = {}
  for (const key of Object.keys(patch)) {
    if (!CONFIG_FIELDS.has(key)) throw new Error(`不支持的配置项: ${key}`)
  }
  for (const key of CONFIG_STRING_FIELDS) {
    if (!(key in patch)) continue
    if (typeof patch[key] !== 'string') throw new Error(`配置项 ${key} 必须是字符串。`)
    const value = patch[key].trim()
    if (value.includes('\0')) throw new Error(`配置项 ${key} 不能包含空字符。`)
    if (CONFIG_REQUIRED_FIELDS.has(key) && !value) throw new Error(`配置项 ${key} 不能为空。`)
    normalized[key] = value
  }
  if ('scanDepth' in patch) {
    if (!Number.isInteger(patch.scanDepth) || patch.scanDepth < 1 || patch.scanDepth > 12) {
      throw new Error('扫描深度 scanDepth 必须是 1 到 12 之间的整数。')
    }
    normalized.scanDepth = patch.scanDepth
  }
  if ('toolPaths' in patch) {
    const tools = patch.toolPaths
    if (!tools || typeof tools !== 'object' || Array.isArray(tools)) {
      throw new Error('toolPaths 必须是一个对象。')
    }
    normalized.toolPaths = {}
    for (const key of Object.keys(tools)) {
      if (!TOOL_PATH_FIELDS.includes(key)) throw new Error(`不支持的工具路径: ${key}`)
      if (typeof tools[key] !== 'string') throw new Error(`工具路径 ${key} 必须是字符串。`)
      const value = tools[key].trim()
      if (value.includes('\0')) throw new Error(`工具路径 ${key} 不能包含空字符。`)
      normalized.toolPaths[key] = value
    }
  }
  if ('frontendBuildScripts' in patch) {
    const map = patch.frontendBuildScripts
    if (!map || typeof map !== 'object' || Array.isArray(map)) {
      throw new Error('frontendBuildScripts 必须是一个对象。')
    }
    normalized.frontendBuildScripts = {}
    for (const [key, value] of Object.entries(map)) {
      if (!key.trim()) throw new Error('frontendBuildScripts 的工程路径不能为空。')
      if (typeof value !== 'string') throw new Error(`工程 ${key} 的构建脚本必须是字符串。`)
      const script = value.trim()
      if (script.includes('\0')) throw new Error('构建脚本不能包含空字符。')
      normalized.frontendBuildScripts[key.trim()] = script
    }
  }
  if ('devServices' in patch) {
    const services = patch.devServices
    if (!services || typeof services !== 'object' || Array.isArray(services)) {
      throw new Error('devServices 必须是一个对象。')
    }
    normalized.devServices = {}
    for (const role of ['frontend', 'backend']) {
      const entry = services[role]
      if (entry === undefined) continue
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw new Error(`devServices.${role} 必须是一个对象。`)
      }
      const normalizedEntry = {}
      for (const key of ['project', 'command']) {
        if (!(key in entry)) continue
        if (typeof entry[key] !== 'string') throw new Error(`devServices.${role}.${key} 必须是字符串。`)
        const value = entry[key].trim()
        if (value.includes('\0')) throw new Error(`devServices.${role}.${key} 不能包含空字符。`)
        normalizedEntry[key] = value
      }
      normalized.devServices[role] = normalizedEntry
    }
  }
  return normalized
}

function dataDir(workspace) { return path.join(workspace, DATA_DIR) }

async function readJson(file, fallback) {
  try {
    const raw = await fs.readFile(file, 'utf8')
    return JSON.parse(raw)
  } catch { return structuredClone(fallback) }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, JSON.stringify(value, null, 2) + '\n', 'utf8')
}

export async function loadConfig(workspace) {
  const stored = await readJson(path.join(dataDir(workspace), CONFIG_FILE), {})
  const defaults = structuredClone(DEFAULT_CONFIG)
  const cfg = { ...defaults, ...stored }
  // Migrate the old hardcoded path (or an empty value) to this user's Downloads.
  if (!cfg.outputDir || cfg.outputDir === LEGACY_OUTPUT_DIR) cfg.outputDir = defaults.outputDir
  cfg.toolPaths = { ...defaults.toolPaths, ...(stored.toolPaths || {}) }
  cfg.frontendBuildScripts = { ...defaults.frontendBuildScripts, ...(stored.frontendBuildScripts || {}) }
  cfg.devServices = {
    frontend: { ...defaults.devServices.frontend, ...(stored.devServices?.frontend || {}) },
    backend: { ...defaults.devServices.backend, ...(stored.devServices?.backend || {}) },
  }
  return cfg
}

export async function saveConfig(workspace, patch) {
  const file = path.join(dataDir(workspace), CONFIG_FILE)
  const defaults = structuredClone(DEFAULT_CONFIG)
  const stored = await readJson(file, {})
  const current = { ...defaults, ...stored }
  if (!current.outputDir || current.outputDir === LEGACY_OUTPUT_DIR) current.outputDir = defaults.outputDir
  for (const [key, value] of Object.entries(normalizeConfigPatch(patch))) {
    if (key === 'toolPaths') current.toolPaths = { ...current.toolPaths, ...value }
    else if (key === 'frontendBuildScripts') current.frontendBuildScripts = { ...current.frontendBuildScripts, ...value }
    else if (key === 'devServices') {
      current.devServices = {
        frontend: { ...(current.devServices?.frontend || {}), ...(value.frontend || {}) },
        backend: { ...(current.devServices?.backend || {}), ...(value.backend || {}) },
      }
    }
    else current[key] = value
  }
  await writeJson(file, current)
  return current
}

async function loadState(workspace) {
  return readJson(path.join(dataDir(workspace), STATE_FILE), { repos: {} })
}

async function saveState(workspace, state) {
  await writeJson(path.join(dataDir(workspace), STATE_FILE), state)
}

function shanghaiDate(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(d)
  const get = (t) => parts.find((p) => p.type === t).value
  return `${get('year')}${get('month')}${get('day')}`
}

async function exists(p) {
  try { await fs.access(p); return true } catch { return false }
}

async function resolveTool(ctx, name, configured, signal) {
  if (configured) {
    const candidate = path.isAbsolute(configured) ? configured : path.resolve(configured)
    if (await exists(candidate)) return candidate
  }
  return ctx.subprocess.resolveExecutable(name, undefined, signal)
}

async function run(ctx, argv, cwd, signal, maxBytes = 8 * 1024 * 1024) {
  const handle = ctx.subprocess.spawn({
    argv, cwd,
    stdio: {
      stdin: 'ignore',
      stdout: { maxBytes },
      stderr: { maxBytes },
    },
    graceMs: 8000,
    signal,
  })
  const outcome = await handle.done
  const out = handle.collected.stdout?.readFrom(0)?.text ?? ''
  const err = handle.collected.stderr?.readFrom(0)?.text ?? ''
  return { ...outcome, out, err }
}

async function git(ctx, exe, cwd, args, signal) {
  const r = await run(ctx, [exe, ...args], cwd, signal)
  if (r.exitCode !== 0) {
    const msg = (r.err || r.out).trim()
    throw new Error(`git ${args.join(' ')} failed (exit ${r.exitCode}): ${msg}`)
  }
  return r.out.trim()
}

async function findRepoRoot(ctx, gitExe, workspace, signal) {
  try {
    const root = await git(ctx, gitExe, workspace, ['rev-parse', '--show-toplevel'], signal)
    return path.normalize(root)
  } catch { return null }
}

// Discover frontend (Vue / React) and Maven projects under root, bounded by depth.
export async function discoverProjects(root, config, signal) {
  const projects = []
  const maxDepth = Math.max(1, config.scanDepth || 6)
  const skip = new Set(['node_modules', '.git', 'dist', 'target', 'build', 'out', 'ai-plan', '.idea', '.vscode', '.mvn'])

  async function walk(dir, depth) {
    if (signal?.aborted || depth > maxDepth) return
    let entries
    try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { return }
    const names = new Set(entries.map((e) => e.name))

    if (names.has('pom.xml')) {
      let pom = ''
      try { pom = await fs.readFile(path.join(dir, 'pom.xml'), 'utf8') } catch {}
      const artifact = (pom.match(/<artifactId>\s*([^<]+?)\s*<\/artifactId>/) || [])[1] || path.basename(dir)
      const modules = [...pom.matchAll(/<module>\s*([^<]+?)\s*<\/module>/g)].map((m) => m[1])
      const packaging = (pom.match(/<packaging>\s*([^<]+?)\s*<\/packaging>/) || [])[1] || 'jar'
      const isSpringBoot = /spring-boot-maven-plugin|spring-boot-starter-parent/.test(pom)
      projects.push({
        type: 'maven', dir, relative: path.relative(root, dir) || '.',
        name: artifact, modules, pom,
        isAggregator: packaging === 'pom' && modules.length > 0,
        isSpringBoot,
        devScripts: isSpringBoot ? ['spring-boot:run'] : [],
      })
    }

    if (names.has('package.json')) {
      let pkg = {}
      try { pkg = JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8')) } catch {}
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) }
      const isVue = !!(deps.vue || deps.vite || deps.nuxt || deps['@vue/cli-service'] ||
        names.has('vue.config.js') || [...names].some((n) => /^vite\.config\./.test(n)))
      const isReact = !!(deps.react || deps['react-dom'] || deps.dva || deps.umi ||
        deps.next || deps.roadhog || names.has('.webpackrc') ||
        names.has('.roadhogrc') || names.has('.roadhogrc.js'))
      if (isVue || isReact) {
        const scripts = (pkg.scripts && typeof pkg.scripts === 'object' && !Array.isArray(pkg.scripts))
          ? pkg.scripts : {}
        const buildScripts = Object.keys(scripts).filter((name) => /^build/i.test(name))
        const devScripts = Object.keys(scripts).filter((name) => /^(dev|start|serve)$/i.test(name))
        projects.push({
          type: isVue ? 'vue' : 'react', dir, relative: path.relative(root, dir) || '.',
          name: pkg.name || path.basename(dir),
          hasYarnLock: names.has('yarn.lock'),
          hasPackageLock: names.has('package-lock.json') || names.has('pnpm-lock.yaml'),
          buildScripts,
          devScripts,
        })
      }
    }

    for (const e of entries) {
      if (!e.isDirectory() || skip.has(e.name)) continue
      await walk(path.join(dir, e.name), depth + 1)
    }
  }

  await walk(root, 0)
  return projects
}

// Collect every .sql file under root (bounded by scanDepth, skipping build
// output dirs). Used by force mode, where git change detection is bypassed.
async function discoverSqlFiles(root, config, signal) {
  const maxDepth = Math.max(1, config.scanDepth || 6)
  const skip = new Set(['node_modules', '.git', 'dist', 'target', 'build', 'out', 'ai-plan', '.idea', '.vscode', '.mvn'])
  const found = []
  async function walk(dir, depth) {
    if (signal?.aborted || depth > maxDepth) return
    let entries
    try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (!skip.has(e.name)) await walk(p, depth + 1)
      } else if (/\.sql$/i.test(e.name)) {
        found.push(p)
      }
    }
  }
  await walk(root, 0)
  return found
}

function isUnder(file, dir, root) {
  const rel = path.relative(root, file)
  const base = path.relative(root, dir)
  if (!base || base === '.') return true
  const norm = rel.split(path.sep).join('/')
  const b = base.split(path.sep).join('/')
  return norm === b || norm.startsWith(b + '/')
}

function formatName(template, project, date) {
  return template
    .replace(/\{project\}/g, project)
    .replace(/\{date\}/g, date)
    .replace(/\{yyyyMMdd\}/g, date)
    .replace(/\{timestamp\}/g, String(Date.now()))
}

export async function resolveToolchain(ctx, config, signal) {
  const tp = config.toolPaths || {}
  const [gitExe, maven, yarn, npm, zip] = await Promise.all([
    resolveTool(ctx, 'git', tp.git, signal),
    resolveTool(ctx, 'mvn', tp.maven, signal).catch(() => null),
    resolveTool(ctx, 'yarn', tp.yarn, signal).catch(() => null),
    resolveTool(ctx, 'npm', tp.npm, signal).catch(() => null),
    resolveTool(ctx, 'tar', tp.zip, signal).catch(() => null),
  ])
  // Frontend: yarn only when available, otherwise npm.
  const frontend = yarn ? { name: 'yarn', exe: yarn } : { name: 'npm', exe: npm }
  return { git: gitExe, maven, yarn, npm, zip, frontend }
}

// Pick the best dev start command for a project from the scripts/tools we found.
// Returns { project, command, source } or null when no sensible default exists.
export function suggestDevService(role, projects, config, toolchain) {
  const selected = (config.devServices && config.devServices[role]) || {}
  const candidates = projects.filter((p) => (
    role === 'backend' ? p.type === 'maven' : (p.type === 'vue' || p.type === 'react')
  ))
  const byRelative = (rel) => candidates.find((p) => p.relative === rel) || null
  const project = byRelative(selected.project) || candidates[0] || null
  if (!project) return null

  let command = selected.command || ''
  let source = command ? 'custom' : 'auto'
  if (!command) {
    if (role === 'backend') {
      command = 'mvn spring-boot:run'
    } else {
      const script = (project.devScripts || []).find((s) => /^dev$/i.test(s))
        || (project.devScripts || []).find((s) => /^start$/i.test(s))
        || (project.devScripts || [])[0]
      if (script) {
        const exe = toolchain?.frontend?.name === 'yarn' ? 'yarn' : 'npm'
        command = exe === 'yarn' ? `yarn ${script}` : `npm run ${script}`
      }
    }
  }
  if (!command) return null
  return { project, command, source }
}

// Turn a configured command string into argv, resolving the leading tool to a
// real executable via the toolchain. Falls back to the raw token for unknown
// tools (e.g. a direct binary path). Only the first token is resolved so
// arguments such as `run dev` or `spring-boot:run` stay intact.
export function commandToArgv(command, toolchain) {
  const tokens = String(command || '').trim().split(/\s+/).filter(Boolean)
  if (!tokens.length) throw new Error('启动命令为空。')
  const [tool, ...args] = tokens
  const tc = toolchain || {}
  let exe = tool
  if (/^(npm|npx)$/i.test(tool) && tc.npm) exe = tc.npm
  else if (/^yarn$/i.test(tool) && tc.yarn) exe = tc.yarn
  else if (/^mvnw?$/i.test(tool) && tc.maven) exe = tc.maven
  return [exe, ...args]
}

export function getPlan(id) { return plans.get(id) || null }

// Build a release plan without mutating anything.
export async function planRelease(ctx, { workspace, since, agent, signal, force = false } = {}) {
  const ws = workspace || workspaceFor(ctx, agent)
  const config = await loadConfig(ws)
  const tc = await resolveToolchain(ctx, config, signal)
  const repoRoot = await findRepoRoot(ctx, tc.git, ws, signal)

  const warnings = []
  if (!repoRoot) warnings.push('工作区不是 git 仓库，无法按提交分析改动；将只统计未提交的工作区改动。')

  const projects = await discoverProjects(repoRoot || ws, config, signal)
  const state = await loadState(ws)
  const saved = repoRoot ? state.repos[repoRoot] : null
  let baseline = since || saved?.lastPackageCommit || config.baselineRef || 'HEAD'

  let headCommit = ''
  let committedFiles = []
  let commits = []
  if (repoRoot) {
    headCommit = await git(ctx, tc.git, repoRoot, ['rev-parse', 'HEAD'], signal)
    if (baseline !== 'HEAD') {
      const ok = await run(ctx, [tc.git, 'rev-parse', '--verify', baseline], repoRoot, signal)
      if (ok.exitCode !== 0) {
        warnings.push(`基线 ${baseline} 不存在，回退为 HEAD（仅未提交改动）。`)
        baseline = 'HEAD'
      }
    }
    if (baseline !== headCommit) {
      const range = `${baseline}..HEAD`
      committedFiles = (await git(ctx, tc.git, repoRoot, ['diff', '--name-only', range], signal))
        .split('\n').map((s) => s.trim()).filter(Boolean)
      commits = (await git(ctx, tc.git, repoRoot, ['log', '--oneline', '--no-decorate', range], signal))
        .split('\n').map((s) => s.trim()).filter(Boolean)
    }
  }

  const worktreeFiles = repoRoot
    ? (await git(ctx, tc.git, repoRoot, ['status', '--porcelain', '--untracked-files=all'], signal))
        .split('\n').filter(Boolean).map((line) => line.slice(3).trim()).filter(Boolean)
    : []

  const changedFiles = [...new Set([...committedFiles, ...worktreeFiles])]
  const root = repoRoot || ws

  for (const p of projects) {
    p.changedFiles = changedFiles.filter((f) => isUnder(path.join(root, f), p.dir, root))
    p.changed = force ? true : p.changedFiles.length > 0
    if (p.type === 'maven') {
      p.buildTool = tc.maven ? 'mvn' : 'maven (未找到)'
      p.buildCmd = tc.maven ? `mvn ${config.backendCommand}` : ''
    } else {
      const detected = Array.isArray(p.buildScripts) ? p.buildScripts : []
      const chosen = config.frontendBuildScripts?.[p.relative]
      const script = chosen && detected.includes(chosen)
        ? chosen
        : (detected[0] || config.frontendBuildScript || 'build')
      p.buildScript = script
      p.buildTool = tc.frontend.name
      p.buildCmd = tc.frontend.name === 'yarn' ? `yarn ${script}` : `npm run ${script}`
    }
  }

  // A parent pom change marks all its modules as changed.
  for (const p of projects) {
    if (p.type !== 'maven' || !p.modules?.length) continue
    const ownPom = path.join(p.relative, 'pom.xml').split(path.sep).join('/')
    if (p.changedFiles.some((f) => f.split(path.sep).join('/') === ownPom)) {
      for (const m of p.modules) {
        const child = projects.find((c) => path.resolve(c.dir) === path.resolve(p.dir, m))
        if (child) child.changed = true
      }
    }
  }

  // Aggregator poms (packaging=pom) produce no jar; they only trigger their modules.
  const changedProjects = projects.filter((p) => p.changed && !(p.type === 'maven' && p.isAggregator))
  const sqlFiles = force
    ? await discoverSqlFiles(root, config, signal)
    : changedFiles
        .filter((f) => /\.sql$/i.test(f))
        .map((f) => path.join(root, f))
        .filter((f) => fsSync.existsSync(f))

  const projName = config.projectName || (repoRoot ? path.basename(repoRoot) : path.basename(ws))
  const date = shanghaiDate()
  const packageName = formatName(config.nameTemplate, projName, date)
  const outputPath = path.join(config.outputDir, `${packageName}.zip`)

  const plan = {
    id: randomUUID(), workspace: ws, repoRoot, root,
    projectName: projName, baseline, headCommit,
    commits, changedFiles, worktreeFiles,
    projects: projects.map(({ pom, ...rest }) => rest),
    changedProjects, sqlFiles,
    packageName, outputPath, outputDir: config.outputDir, force,
    toolchain: tc, config, warnings,
    createdAt: new Date().toISOString(),
  }
  plans.set(plan.id, plan)
  return plan
}

function summarizePlan(plan) {
  return {
    planId: plan.id,
    workspace: plan.workspace,
    repoRoot: plan.repoRoot,
    projectName: plan.projectName,
    baseline: plan.baseline,
    headCommit: plan.headCommit.slice(0, 10),
    commits: plan.commits.slice(0, 30),
    changedFileCount: plan.changedFiles.length,
    changedModules: plan.changedProjects.map((p) => ({
      type: p.type, name: p.name, path: p.relative, buildTool: p.buildTool, buildCmd: p.buildCmd,
      buildScript: p.buildScript || '',
    })),
    sqlFiles: plan.sqlFiles.map((f) => path.relative(plan.root, f)),
    detectedProjects: plan.projects.length,
    packageName: plan.packageName,
    outputPath: plan.outputPath,
    force: !!plan.force,
    frontend: plan.toolchain.frontend.name,
    maven: plan.toolchain.maven ? 'available' : 'missing',
    warnings: plan.warnings,
  }
}

export async function describePlan(ctx, args) {
  const plan = await planRelease(ctx, args)
  return summarizePlan(plan)
}

async function makeZip(ctx, zipExe, srcDir, outFile, cwd, signal) {
  await fs.mkdir(path.dirname(outFile), { recursive: true })
  if (fsSync.existsSync(outFile)) await fs.rm(outFile, { force: true })
  const r = await run(ctx, [zipExe, '-a', '-c', '-f', outFile, '-C', srcDir, '.'], cwd, signal)
  if (r.exitCode !== 0) throw new Error(`打包失败: ${(r.err || r.out).trim()}`)
}

// Execute the build + patch packaging for a stored plan id.
export async function executePlan(ctx, { planId, agent, signal, onProgress } = {}) {
  const plan = plans.get(planId) || await planRelease(ctx, { workspace: workspaceFor(ctx, agent), agent, signal })
  const { config, toolchain: tc, root } = plan
  const progress = (event) => {
    try {
      onProgress?.({ at: new Date().toISOString(), ...event })
    } catch {}
  }
  if (!tc.zip) throw new Error('未找到可用的 zip 工具（tar.exe）。')
  if (plan.changedProjects.length === 0 && plan.sqlFiles.length === 0) {
    const reason = plan.force ? '未识别到可打包的工程或 SQL 文件。' : '没有检测到需要打包的改动。'
    progress({ stage: 'done', level: 'success', message: reason })
    return { planId: plan.id, ok: true, skipped: true, reason, outputPath: plan.outputPath }
  }

  const workDir = path.join(dataDir(plan.workspace), 'staging', plan.id)
  const frontendDir = path.join(workDir, 'frontend')
  const backendDir = path.join(workDir, 'backend')
  const sqlDir = path.join(workDir, 'sql')
  await fs.rm(workDir, { recursive: true, force: true })
  await fs.mkdir(frontendDir, { recursive: true })
  await fs.mkdir(backendDir, { recursive: true })
  await fs.mkdir(sqlDir, { recursive: true })

  const log = []
  progress({ stage: 'prepare', message: `开始打包 ${plan.packageName}，正在准备构建目录。` })
  for (const p of plan.changedProjects) {
    if (signal?.aborted) throw new Error('打包已取消。')
    if (p.type !== 'maven') {
      const exe = tc.frontend.exe
      const script = p.buildScript || config.frontendBuildScript || 'build'
      const args = tc.frontend.name === 'yarn'
        ? [script]
        : ['run', script]
      const startLine = `[前端] ${p.name}: ${tc.frontend.name} ${args.join(' ')} @ ${p.relative}`
      log.push(startLine)
      progress({ stage: 'frontend', level: 'info', project: p.name, message: startLine })
      const r = await run(ctx, [exe, ...args], p.dir, signal)
      if (r.exitCode !== 0) throw new Error(`前端构建失败 ${p.name}: ${(r.err || r.out).trim()}`)
      const distDir = path.join(p.dir, 'dist')
      if (!fsSync.existsSync(distDir)) throw new Error(`前端构建未产出 dist 目录: ${p.dir}`)
      const zipPath = path.join(frontendDir, `${p.name}-dist.zip`)
      await makeZip(ctx, tc.zip, distDir, zipPath, p.dir, signal)
      const doneLine = `[前端] ${p.name} 构建完成，已压缩 dist -> ${path.basename(zipPath)}`
      log.push(doneLine)
      progress({ stage: 'frontend', level: 'success', project: p.name, message: doneLine })
    } else {
      if (!tc.maven) throw new Error('未找到 Maven，无法构建后端。')
      const args = (config.backendCommand || 'clean package -DskipTests -T 1C').split(/\s+/).filter(Boolean)
      const startLine = `[后端] ${p.name}: mvn ${args.join(' ')} @ ${p.relative}`
      log.push(startLine)
      progress({ stage: 'backend', level: 'info', project: p.name, message: startLine })
      const r = await run(ctx, [tc.maven, ...args], p.dir, signal)
      if (r.exitCode !== 0) throw new Error(`后端构建失败 ${p.name}: ${(r.err || r.out).trim()}`)
      const target = path.join(p.dir, 'target')
      const jars = (await fs.readdir(target)).filter((f) =>
        f.endsWith('.jar') && !/-sources|-javadoc|-tests\.jar$/.test(f) && !/^original-/.test(f))
      if (!jars.length) throw new Error(`后端未产出 jar: ${p.dir}`)
      for (const jar of jars) await fs.copyFile(path.join(target, jar), path.join(backendDir, jar))
      const doneLine = `[后端] ${p.name} 构建完成，已收集 ${jars.length} 个 jar`
      log.push(doneLine)
      progress({ stage: 'backend', level: 'success', project: p.name, message: doneLine })
    }
  }

  for (const f of plan.sqlFiles) {
    await fs.copyFile(f, path.join(sqlDir, path.basename(f)))
    const line = `[SQL] ${path.relative(root, f)}`
    log.push(line)
    progress({ stage: 'sql', level: 'info', message: line })
  }

  const manifest = {
    name: plan.packageName,
    createdAt: new Date().toISOString(),
    project: plan.projectName,
    baseline: plan.baseline,
    headCommit: plan.headCommit,
    force: !!plan.force,
    commits: plan.commits,
    changedFiles: plan.changedFiles,
    modules: plan.changedProjects.map((p) => ({
      type: p.type, name: p.name, path: p.relative, buildTool: p.buildTool,
      buildScript: p.buildScript || '',
    })),
    sqlFiles: plan.sqlFiles.map((f) => path.relative(root, f)),
  }
  await writeJson(path.join(workDir, 'manifest.json'), manifest)
  progress({ stage: 'package', level: 'info', message: '正在生成发布包…' })
  await makeZip(ctx, tc.zip, workDir, plan.outputPath, plan.workspace, signal)
  progress({ stage: 'package', level: 'success', message: `发布包已生成: ${plan.outputPath}` })

  // Record baseline so the next run starts from this commit.
  if (plan.repoRoot && plan.headCommit) {
    const state = await loadState(plan.workspace)
    state.repos[plan.repoRoot] = {
      lastPackageCommit: plan.headCommit,
      lastPackageAt: new Date().toISOString(),
      lastPackageName: plan.packageName,
      lastWorktreeFiles: plan.worktreeFiles,
    }
    await saveState(plan.workspace, state)
    progress({ stage: 'baseline', level: 'success', message: `打包基线已更新: ${plan.headCommit.slice(0, 10)}` })
  }

  progress({ stage: 'done', level: 'success', message: `打包完成: ${plan.packageName}` })
  return { planId: plan.id, ok: true, skipped: false, outputPath: plan.outputPath, packageName: plan.packageName, log }
}

export async function updateConfig(ctx, { workspace, patch, agent } = {}) {
  const ws = workspace || workspaceFor(ctx, agent)
  return saveConfig(ws, patch || {})
}

export async function readConfig(ctx, { workspace, agent } = {}) {
  const ws = workspace || workspaceFor(ctx, agent)
  return loadConfig(ws)
}
