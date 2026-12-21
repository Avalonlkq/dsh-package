// release-kit — detect Vue/Maven projects, package changed frontends/backends/SQL into a dated patch zip.
// Runtime deps: node: builtins only. Services injected: tools, actionCards, skills, subprocess, workingDirectory.
import { readFile } from 'node:fs/promises'
import {
  workspaceFor, describePlan, executePlan, updateConfig, readConfig, getPlan,
  resolveToolchain, discoverProjects,
} from './core.js'
import { createReleaseWebApi } from './host-api.js'

export const name = 'release-kit'
export const inject = ['tools', 'actionCards', 'skills', 'subprocess', 'workingDirectory']

const ACTION = 'release_build_patch'

// A structural stand-in for a Zod schema: action-cards only calls safeParse(proposal.details).
const detailsSchema = {
  safeParse(value) {
    const ok = value && typeof value === 'object'
      && typeof value.planId === 'string' && value.planId.length > 0
      && typeof value.packageName === 'string' && value.packageName.length > 0
      && typeof value.outputPath === 'string' && value.outputPath.length > 0
    if (!ok) return { success: false }
    return {
      success: true,
      data: {
        planId: value.planId,
        packageName: value.packageName,
        outputPath: value.outputPath,
        projectName: String(value.projectName || ''),
        baseline: String(value.baseline || 'HEAD'),
        moduleCount: Number(value.moduleCount) || 0,
      },
    }
  },
}

function text(value) {
  return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]
}

function settled(cardId, phase, data) {
  return { status: 'settled', decision: { cardId, action: ACTION, phase, data } }
}

function refused(reason) {
  return { status: 'refused', reason }
}

function registerSkill(ctx) {
  const candidate = {
    name: 'release-patch',
    description: 'Plan or produce a production patch package when the user says 打包 / 打生产包 / 发布包 / 一键打包 / 打包发布, or asks to package recent unpublished frontend, backend and SQL changes into a release zip. Load this before inspecting the workspace. It explains how to analyze git changes and offer the one-click build card. Not for ordinary builds, code questions, or when the user only wants explanation.',
    provider: 'dsh-release-kit',
    source: 'bundled',
    rank: 100,
    locator: null,
    invocation: { modelInvocable: true, userInvocable: false },
  }
  ctx.skills.registerProvider(ctx.actionCards.skillProvider(candidate, async (_candidate, options) => {
    const instructions = await readFile(new URL('./skills/release-patch.md', import.meta.url), {
      encoding: 'utf8', signal: options.signal,
    })
    const { rank: _rank, locator: _locator, ...summary } = candidate
    return { ...summary, content: instructions }
  }))
}

export function apply(ctx) {
  const operations = new Set()
  const abort = new AbortController()
  let closing = false
  const tracked = (op) => {
    operations.add(op)
    return op.finally(() => operations.delete(op))
  }

  // ---- Agent tools ----
  ctx.tools.register({
    name: 'release_scan',
    description: '扫描工作区，识别前端（Vue / React）/ Maven（含多模块）工程，并报告可用的前端构建脚本、构建工具（yarn/npm/maven）与默认输出目录。只读，不改动任何文件。',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => text(value),
    },
    execute: async (args, exec) => {
      const ws = workspaceFor(ctx, exec.agent)
      const cfg = await readConfig(ctx, { workspace: ws })
      const tc = await resolveToolchain(ctx, cfg, exec.signal)
      const projects = await discoverProjects(ws, cfg, exec.signal)
      return {
        workspace: ws,
        toolchain: { git: !!tc.git, maven: !!tc.maven, yarn: !!tc.yarn, npm: !!tc.npm, frontend: tc.frontend.name, zip: !!tc.zip },
        outputDir: cfg.outputDir,
        nameTemplate: cfg.nameTemplate,
        projects: projects.map((p) => ({
          type: p.type, name: p.name, path: p.relative,
          ...(p.type === 'maven' ? { modules: p.modules } : {}),
          ...(p.type !== 'maven' ? { buildScripts: p.buildScripts || [] } : {}),
        })),
      }
    },
  })

  ctx.tools.register({
    name: 'release_plan',
    description: '分析自上次打包基线以来的 git 改动（已提交未打包 + 工作区未提交），判断需要重新打包的子模块，收集改动的 .sql 文件，计算包名与输出路径。只读。返回 planId 供 release_build 或一键卡片使用。',
    parameters: {
      type: 'object',
      properties: {
        since: { type: 'string', description: '可选的基线提交（commit/tag）。省略则使用上次打包记录的基线，再省略则使用 HEAD。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => text(value),
    },
    timeoutMs: 120000,
    execute: async (args, exec) => describePlan(ctx, {
      workspace: workspaceFor(ctx, exec.agent),
      since: args.since || undefined,
      agent: exec.agent,
      signal: exec.signal,
    }),
  })

  ctx.tools.register({
    name: 'release_build',
    description: '执行打包：编译改动的前端（yarn build / npm run build）与后端（mvn clean package -DskipTests -T 1C），前端 dist 先打 zip，再连同后端 jar 与 .sql 打成「工程名-patch-yyyymmdd.zip」到输出目录。会更新打包基线。传入 release_plan 返回的 planId。',
    parameters: {
      type: 'object',
      properties: {
        planId: { type: 'string', description: 'release_plan 返回的 planId。省略则即时重新分析。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => text(value),
    },
    timeoutMs: 600000,
    presentCall: (args) => ({
      card: 'terminal', title: 'release build',
      description: args.planId ? `打包 ${args.planId}` : '打包（即时分析）',
    }),
    presentResult: (args, result) => ({
      card: 'terminal', title: 'release build',
      output: typeof result === 'string' ? result : JSON.stringify(result, null, 2),
      exitCode: result?.ok === false ? 1 : 0,
    }),
    execute: async (args, exec) => {
      if (args.planId && !getPlan(args.planId)) throw new Error(`未知的 planId: ${args.planId}，请先调用 release_plan。`)
      return executePlan(ctx, {
        planId: args.planId || undefined,
        agent: exec.agent,
        signal: exec.signal,
      })
    },
  })

  ctx.tools.register({
    name: 'release_config',
    description: '查看或修改打包配置：输出目录 outputDir、包名模板 nameTemplate（支持 {project}/{date}/{yyyyMMdd}）、工程名 projectName、基线 baselineRef、构建工具路径 toolPaths.{maven,yarn,npm,git,zip}、后端命令 backendCommand、前端构建脚本 frontendBuildScript、按工程覆盖的构建脚本 frontendBuildScripts（{"<工程相对路径>":"<脚本名>"}）。传 action=show 查看，action=set 并在 values 中给出要修改的字段。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['show', 'set'], description: 'show 查看当前配置；set 更新配置。' },
        values: { type: 'object', additionalProperties: true, description: 'action=set 时要修改的字段，例如 {"outputDir":"D:\\\\out","toolPaths":{"maven":"D:\\\\mvn\\\\bin\\\\mvn.cmd"}}。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => text(value),
    },
    execute: async (args, exec) => {
      const ws = workspaceFor(ctx, exec.agent)
      if (args.action === 'set') return { ok: true, config: await updateConfig(ctx, { workspace: ws, patch: args.values || {} }) }
      return { ok: true, config: await readConfig(ctx, { workspace: ws }) }
    },
  })

  // ---- One-click action card ----
  registerSkill(ctx)
  ctx.actionCards.register({
    action: ACTION,
    details: detailsSchema,
    verbs: { build: { global: true, writes: true } },
    openPhases: ['failed'],
    statusGuidance: 'A failed build can be retried from its existing card by clicking Build again; no new proposal is needed. A built card reports the output zip path; do not rebuild unless the user asks. ',
    statusFields: ['packageName', 'outputPath', 'moduleCount'],
    act: (agent, proposal, verb, payload) => tracked((async () => {
      if (verb !== 'build') return refused(`不支持的操作: ${verb}`)
      const d = proposal.details
      if (!d.planId || !getPlan(d.planId)) return refused('打包计划已失效，请重新分析后再打包。')
      const controller = new AbortController()
      const onAbort = () => controller.abort()
      abort.signal.addEventListener('abort', onAbort)
      try {
        const result = await executePlan(ctx, { planId: d.planId, agent, signal: controller.signal })
        if (result.skipped) return settled(proposal.cardId, 'failed', { error: result.reason, packageName: d.packageName })
        return settled(proposal.cardId, 'built', {
          packageName: result.packageName, outputPath: result.outputPath, moduleCount: d.moduleCount,
        })
      } catch (error) {
        return settled(proposal.cardId, 'failed', {
          error: error?.message || String(error), packageName: d.packageName,
        })
      } finally {
        abort.signal.removeEventListener('abort', onAbort)
      }
    })()),
  })

  // ---- Web GUI bridge ----
  // Optional services: the Agent tools keep working in Hosts without a web server.
  ctx.inject(['webServer', 'agents', 'sessionQuery'], (webCtx) => {
    const api = createReleaseWebApi(webCtx, { tracked, hostCtx: ctx })
    webCtx.effect(() => {
      const unregister = api.register()
      return () => {
        unregister()
        api.dispose()
      }
    }, 'release-kit: web api')
  })

  ctx.effect(() => async () => {
    closing = true
    abort.abort()
    await Promise.allSettled([...operations])
  }, 'release-kit: drain builds')
}
