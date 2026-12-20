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

export const DEFAULT_CONFIG = {
  outputDir: 'C:\\Users\\CageLee\\Downloads',
  nameTemplate: '{project}-patch-{date}',
  projectName: '',
  scanDepth: 6,
  baselineRef: '',
  toolPaths: { maven: '', yarn: '', npm: '', git: '', zip: '' },
  backendCommand: 'clean package -DskipTests -T 1C',
  frontendBuildScript: 'build',
}

const plans = new Map()

export function workspaceFor(ctx, agent) {
  try {
    if (agent && agent.session) return ctx.workingDirectory.get(agent.session)
  } catch {}
  return ctx.workingDirectory.defaultDirectory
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
  const cfg = { ...structuredClone(DEFAULT_CONFIG), ...stored }
  cfg.toolPaths = { ...DEFAULT_CONFIG.toolPaths, ...(stored.toolPaths || {}) }
  return cfg
}

export async function saveConfig(workspace, patch) {
  const file = path.join(dataDir(workspace), CONFIG_FILE)
  const current = { ...structuredClone(DEFAULT_CONFIG), ...(await readJson(file, {})) }
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'toolPaths') current.toolPaths = { ...current.toolPaths, ...value }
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

// Discover Vue and Maven projects under root, bounded by depth.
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
      projects.push({
        type: 'maven', dir, relative: path.relative(root, dir) || '.',
        name: artifact, modules, pom,
        isAggregator: packaging === 'pom' && modules.length > 0,
      })
    }

    if (names.has('package.json')) {
      let pkg = {}
      try { pkg = JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8')) } catch {}
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) }
      const isVue = !!(deps.vue || deps.vite || deps.nuxt || deps['@vue/cli-service'] ||
        names.has('vue.config.js') || [...names].some((n) => /^vite\.config\./.test(n)))
      if (isVue) {
        projects.push({
          type: 'vue', dir, relative: path.relative(root, dir) || '.',
          name: pkg.name || path.basename(dir),
          hasYarnLock: names.has('yarn.lock'),
          hasPackageLock: names.has('package-lock.json') || names.has('pnpm-lock.yaml'),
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

export function getPlan(id) { return plans.get(id) || null }

// Build a release plan without mutating anything.
export async function planRelease(ctx, { workspace, since, agent, signal } = {}) {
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
    p.changed = p.changedFiles.length > 0
    if (p.type === 'maven') {
      p.buildTool = tc.maven ? 'mvn' : 'maven (未找到)'
      p.buildCmd = tc.maven ? `mvn ${config.backendCommand}` : ''
    } else {
      p.buildTool = tc.frontend.name
      p.buildCmd = tc.frontend.name === 'yarn' ? 'yarn build' : 'npm run build'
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
  const sqlFiles = changedFiles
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
    packageName, outputPath, outputDir: config.outputDir,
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
    })),
    sqlFiles: plan.sqlFiles.map((f) => path.relative(plan.root, f)),
    detectedProjects: plan.projects.length,
    packageName: plan.packageName,
    outputPath: plan.outputPath,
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
export async function executePlan(ctx, { planId, agent, signal } = {}) {
  const plan = plans.get(planId) || await planRelease(ctx, { workspace: workspaceFor(ctx, agent), agent, signal })
  const { config, toolchain: tc, root } = plan
  if (!tc.zip) throw new Error('未找到可用的 zip 工具（tar.exe）。')
  if (plan.changedProjects.length === 0 && plan.sqlFiles.length === 0) {
    return { planId: plan.id, ok: true, skipped: true, reason: '没有检测到需要打包的改动。', outputPath: plan.outputPath }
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
  for (const p of plan.changedProjects) {
    if (signal?.aborted) throw new Error('打包已取消。')
    if (p.type === 'vue') {
      const exe = tc.frontend.exe
      const args = tc.frontend.name === 'yarn'
        ? ['build']
        : ['run', config.frontendBuildScript || 'build']
      log.push(`[前端] ${p.name}: ${tc.frontend.name} ${args.join(' ')} @ ${p.relative}`)
      const r = await run(ctx, [exe, ...args], p.dir, signal)
      if (r.exitCode !== 0) throw new Error(`前端构建失败 ${p.name}: ${(r.err || r.out).trim()}`)
      const distDir = path.join(p.dir, 'dist')
      if (!fsSync.existsSync(distDir)) throw new Error(`前端构建未产出 dist 目录: ${p.dir}`)
      const zipPath = path.join(frontendDir, `${p.name}-dist.zip`)
      await makeZip(ctx, tc.zip, distDir, zipPath, p.dir, signal)
      log.push(`[前端] 已压缩 dist -> ${path.basename(zipPath)}`)
    } else {
      if (!tc.maven) throw new Error('未找到 Maven，无法构建后端。')
      const args = (config.backendCommand || 'clean package -DskipTests -T 1C').split(/\s+/).filter(Boolean)
      log.push(`[后端] ${p.name}: mvn ${args.join(' ')} @ ${p.relative}`)
      const r = await run(ctx, [tc.maven, ...args], p.dir, signal)
      if (r.exitCode !== 0) throw new Error(`后端构建失败 ${p.name}: ${(r.err || r.out).trim()}`)
      const target = path.join(p.dir, 'target')
      const jars = (await fs.readdir(target)).filter((f) =>
        f.endsWith('.jar') && !/-sources|-javadoc|-tests\.jar$/.test(f) && !/^original-/.test(f))
      if (!jars.length) throw new Error(`后端未产出 jar: ${p.dir}`)
      for (const jar of jars) await fs.copyFile(path.join(target, jar), path.join(backendDir, jar))
      log.push(`[后端] 已收集 ${jars.length} 个 jar`)
    }
  }

  for (const f of plan.sqlFiles) {
    await fs.copyFile(f, path.join(sqlDir, path.basename(f)))
    log.push(`[SQL] ${path.relative(root, f)}`)
  }

  const manifest = {
    name: plan.packageName,
    createdAt: new Date().toISOString(),
    project: plan.projectName,
    baseline: plan.baseline,
    headCommit: plan.headCommit,
    commits: plan.commits,
    changedFiles: plan.changedFiles,
    modules: plan.changedProjects.map((p) => ({ type: p.type, name: p.name, path: p.relative, buildTool: p.buildTool })),
    sqlFiles: plan.sqlFiles.map((f) => path.relative(root, f)),
  }
  await writeJson(path.join(workDir, 'manifest.json'), manifest)
  await makeZip(ctx, tc.zip, workDir, plan.outputPath, plan.workspace, signal)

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
  }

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
