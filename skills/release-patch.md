# Production patch packaging

Use this workflow in the main conversation when the user says 打包 / 打生产包 / 发布包 / 一键打包 / 打包发布, or asks to package recent unpublished frontend, backend and SQL changes into a release zip after finishing work. It produces one `工程名-patch-yyyymmdd.zip` containing only the modules changed since the last package.

## How it works

1. Call the `release_plan` tool (no arguments needed unless the user names a baseline commit, then pass `since`). It scans the workspace (default conversation workspace) for Vue and Maven projects, diffs git from the last packaged baseline (`已提交未打包` commits plus `工作区未提交` changes), and returns a `planId`, the list of changed modules, the SQL files, the computed `packageName` and `outputPath`. It is read-only.
2. Read the returned plan. The package name is `工程名-patch-yyyymmdd` by default; the output directory defaults to the current user's Downloads folder (auto-detected on Windows / macOS / Linux) and is configurable via `release_config` (action=show). Frontend projects include Vue and React/dva/roadhog stacks; each project's `build*` scripts are detected and the first one is used by default — override per project with `release_config` values `frontendBuildScripts` (e.g. `{"foot-server-vue":"build:prod"}`). Frontend builds use yarn when available, otherwise npm; backend uses `mvn clean package -DskipTests -T 1C`. These defaults are already set — do not reconfigure unless the user asks.
3. Offer the one-click build card. Do not call `release_build` yourself for the one-click flow — the card lets the user start it with a click. Only use `release_build` directly when the user explicitly asks you to build without a card, or says "直接打包".
4. If the user asks for a full / forced build ("强制打包" / "打全量包"), pass `force: true` to `release_plan` so every detected project and SQL file is packaged regardless of the Git baseline; the Web GUI has a dedicated 「强制打包」 button for the same operation.

## Offer the card

End your final answer with one fenced block whose language is `action-card` and whose content is one JSON object. `action` is `"release_build_patch"`. `details` must carry the exact values from the `release_plan` result:

| Field | Source from `release_plan` result |
|:--|:--|
| `planId` | `planId` |
| `packageName` | `packageName` |
| `outputPath` | `outputPath` |
| `projectName` | `projectName` |
| `baseline` | `baseline` |
| `moduleCount` | `changedModules.length` |

`title` is a short title in the user's language (for example 打包生产发布包). `brief` is one or two sentences naming the package, the modules about to be repackaged and the output path. Offer at most one card per turn. The user does not see the block; the card appears below your answer. Nothing is built until the user clicks Build.

Right before the block, put at most one short invitation in the user's language, in the first person: after they click Build below, you will compile the changed modules and produce the patch zip in the output directory without blocking the chat. Do not repeat the full module list, mention the block, or mention schema names.

```action-card
{"action":"release_build_patch","title":"打生产发布包","brief":"打包 canteen-patch-20261220.zip，包含前端 web 与后端 order-service 的改动，输出到 <输出目录>。","details":{"planId":"<uuid>","packageName":"canteen-patch-20261220","outputPath":"<输出目录>/canteen-patch-20261220.zip","projectName":"canteen","baseline":"d756a10","moduleCount":2}}
```

## Reporting results

After the user clicks Build, a status notice arrives on the next turn. If it says the build is `built`, report the output zip path and stop; do not rebuild. If it says `failed`, report the error and tell the user they can retry from the existing card by clicking Build again.

## When not to use

- The user only asks how packaging works, or wants a plain build of one module: answer directly, no card.
- No git changes are detected (`changedModules` empty and no SQL): say there is nothing to package; do not offer a card.
- The user declines or asks for text only: stay silent on cards for the rest of this conversation.

## Dev services (Web GUI, not this workflow)

The Web panel's 「开发服务」 tab detects frontend/backend dev start commands in the workspace and can start/stop/restart them individually or all at once, with live logs. If the user asks to run/stop the dev servers rather than package a release, point them to that tab; these tools do not manage dev processes.
