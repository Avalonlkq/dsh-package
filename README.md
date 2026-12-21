# release-kit（打包发布台）

一个 [DeepSeek Harness](https://github.com/) 插件：扫描工作区里的 Vue / Maven（含多模块）工程，分析 Git 改动，只编译受影响的模块，并把前端 `dist`、后端 `jar` 与 `.sql` 文件打成一个带日期的补丁包 ZIP。

插件同时提供 **Web 图形界面**、**Agent 工具** 和 **一键打包卡片** 三种使用方式，所有文件系统与子进程操作都在 Host 本机完成。

---

## 功能

- **工程扫描**：按可配置深度识别前端（Vue / Vite / Nuxt / React / dva / roadhog / Next / Umi）与 Maven 工程（含聚合 POM 与子模块）。
- **改动分析**：基于上次打包基线，统计「已提交未打包」和「工作区未提交」的改动，只标记真正需要重打的模块，并收集改动的 `.sql` 文件。
- **一键打包**：前端用 `yarn build`（无 yarn 时退化为 `npm run build`），后端用 `mvn clean package -DskipTests -T 1C`；前端 `dist` 先压成 zip，再连同 jar、SQL 与 `manifest.json` 打成最终补丁包。
- **强制打包**：忽略 Git 改动基线，打包当前工作区识别到的**全部**前端 / 后端工程与 SQL 文件。适合全量出包、基线丢失或工具误判没有改动时使用。
- **一键启停前后端**：自动识别工作区里的前端 / 后端工程与启动命令（前端 `npm run dev/start`、后端 `mvn spring-boot:run`），可单独或一键启动 / 停止 / 重启，并实时查看运行日志。进程在 Host 后台运行，不依赖当前会话。
- **前端构建脚本可选**：扫描时自动收集每个前端工程的 `build*` 脚本；有多个选项时可在工程卡片中下拉选择，默认使用第一个。
- **自动基线**：打包成功后把当前 HEAD 记为新基线，下次只处理新增改动。
- **实时日志**：Web 端可查看 Host 后台构建进度，切换标签或关闭页面不会中断任务。
- **跨平台**：输出目录默认自动识别当前登录用户的「下载」目录，兼容 Windows / macOS / Linux。

---

## 安装

在 DSH 中通过插件市场安装本地 bundle，或把本目录作为本地插件链接到当前 profile：

```bash
# 方式一：直接把目录作为 bundle 安装（在 DSH 会话中）
# 使用插件管理器安装 D:\home\dsh-package

# 方式二：在 profile 的 package.json 中声明
"dependencies": {
  "@local/release-kit": "link:D:/home/dsh-package"
}
```

安装后，会话顶部会出现 **「打包发布」** 标签；对话中说出「打包 / 打生产包 / 发布包 / 一键打包」会加载 `release-patch` 技能并给出一键打包卡片。

---

## 快速开始（Web 界面）

1. 打开任意会话，切到顶部的 **「打包发布」** 标签。
2. **配置与工程**：确认输出目录、包名称模板等；点击「扫描工作区」识别工程。
3. **开发服务**：识别前后端工程与启动命令，按需修改后单独启停或一键启停，查看实时日志。
4. **打包任务**：
   - 点击 **「开始打包」**：只打包 Git 改动涉及的模块（常规增量包）。
   - 点击 **「强制打包」**：忽略改动分析，打包全部已识别工程与 SQL 文件（全量包）。
5. 在确认弹窗中核对输出路径后确认，打包任务在 Host 后台执行，可在「执行日志」中实时查看。

> 有未保存的配置修改时，扫描、分析与打包按钮会被禁用，请先保存或撤销。

---

## 配置项

| 字段 | 说明 | 默认值 |
|:--|:--|:--|
| `outputDir` | 补丁包输出目录 | 当前用户下载目录（见下文） |
| `nameTemplate` | 包名模板，支持 `{project}`、`{date}`、`{yyyyMMdd}`、`{timestamp}` | `{project}-patch-{date}` |
| `projectName` | 工程名，留空取 Git 仓库 / 工作区目录名 | 空（自动） |
| `scanDepth` | 工程扫描深度，1–12 | `6` |
| `baselineRef` | 打包基线（commit / tag），留空沿用上次打包提交 | 自动 |
| `backendCommand` | 拼接在 `mvn` 后的后端构建参数 | `clean package -DskipTests -T 1C` |
| `frontendBuildScript` | 前端构建脚本名（兜底，未识别到脚本时使用） | `build` |
| `frontendBuildScripts` | 按工程覆盖的构建脚本，键为工程相对路径，值为脚本名 | `{}` |
| `toolPaths.*` | `maven` / `yarn` / `npm` / `git` / `zip` 路径，留空从 PATH 自动解析 | 自动 |
| `devServices.frontend` | 开发服务前端：工程相对路径与启动命令，留空自动识别 | `{ project: '', command: '' }` |
| `devServices.backend` | 开发服务后端：工程相对路径与启动命令，留空自动识别 | `{ project: '', command: '' }` |

### 开发服务

「开发服务」标签会扫描工作区，为每个前端（Vue / React）和后端（Maven / Spring Boot）工程给出默认启动命令：前端优先 `dev` 脚本，其次 `start`，再退到第一个 `dev/start/serve` 脚本，用 `npm run <script>`（有 yarn 时用 `yarn <script>`）；后端用 `mvn spring-boot:run`。命令与工程可在卡片中修改并点「保存启动配置」持久化到 `devServices`。

点击「启动 / 停止 / 重启」或顶部的「一键启动 / 重启 / 停止全部」管理进程。服务由 Host 的 `subprocess` 管理，日志实时轮询刷新；关闭页面或切换标签不会中断已启动的服务，卸载插件时会自动终止所有开发服务进程。

### 输出目录默认值

首次使用或未保存过配置时，`outputDir` 自动取当前登录用户的下载目录：

- **Windows**：`%USERPROFILE%\Downloads`（例如 `C:\Users\Alice\Downloads`）
- **macOS**：`~/Downloads`
- **Linux**：优先读取 `~/.config/user-dirs.dirs` 中的 `XDG_DOWNLOAD_DIR`（支持本地化目录如 `~/下载`），否则回退到 `~/Downloads`

旧版本写死的 `C:\Users\CageLee\Downloads` 会在加载配置时自动迁移为上述动态路径。也可以在界面里手动改成任意目录。

---

## 强制打包

常规打包基于 Git 基线，只处理改动模块；**强制打包**会：

- 把扫描到的所有前端 / Maven 工程（聚合 POM 除外）都标记为需要构建；
- 收集工作区内所有 `.sql` 文件（受 `scanDepth` 限制，跳过 `node_modules`、`.git`、`target`、`dist` 等目录）；
- 忽略「没有改动」的跳过逻辑；
- 打包完成后**同样会更新 Git 基线**（后续常规打包从这次的 HEAD 开始计算）。

Web 端入口在「打包任务」标签的「强制打包」按钮；Agent 侧可通过 `release_plan` / `release_build`（传 `force`）使用。

---

## 前端构建脚本选择

扫描工程时，插件会读取每个前端工程 `package.json` 的 `scripts`，收集所有以 `build` 开头的脚本名（如 `build`、`build:prod`、`build:stage`）：

- 只有 1 个选项时自动使用，无需配置。
- 有 2 个及以上选项时，「配置与工程」标签的工程卡片会显示一个下拉框，可切换本次使用的脚本。
- 默认使用列表中的**第一个**选项；选择会保存到配置的 `frontendBuildScripts` 中，后续打包沿用。
- 「高级设置」里的 `frontendBuildScript` 是兜底值：仅当工程没有识别到任何 `build*` 脚本时才会使用。

例如 `foot-server-vue` 只有 `build:prod` / `build:stage`，默认会选 `build:prod`；`foot-server-dashboard` 有 `build`，直接使用 `build`。

---

## Agent 工具

| 工具 | 用途 |
|:--|:--|
| `release_scan` | 只读扫描工程与工具链，报告默认输出目录 |
| `release_plan` | 只读分析 Git 改动，返回 `planId`、改动模块、SQL、包名与输出路径 |
| `release_build` | 按 `planId` 执行构建与打包（省略则即时分析），更新基线 |
| `release_config` | `action=show` 查看配置；`action=set` 修改配置 |

对话中说「打包」时，助手会先调用 `release_plan`，再给出一键卡片；点击卡片上的 Build 才开始实际构建。

---

## 打包产物

最终 ZIP（默认名如 `canteen-patch-20261220.zip`）内容：

```
frontend/<工程名>-dist.zip   前端构建产物（每个改动前端一个）
backend/*.jar                后端构建产物（所有改动 Maven 模块）
sql/*.sql                    随包 SQL 脚本
manifest.json                包名、时间、基线、提交、改动文件、模块与 SQL 清单
```

配置与状态保存在工作区的 `ai-plan/release-kit/` 下：

- `config.json`：打包配置
- `state.json`：各仓库的上次打包基线
- `staging/<planId>/`：构建临时目录

---

## 运行要求

- **Git**：改动分析必需（无 Git 仓库时只统计工作区文件）。
- **Maven**：存在后端模块时必需。
- **yarn 或 npm**：存在前端模块时必需（优先 yarn）。
- **tar.exe / zip**：用于生成 ZIP；Windows 使用系统自带的 `tar.exe`，macOS / Linux 使用 `tar`。

以上工具都可在「高级设置」里手动指定路径；留空时从系统 `PATH` 自动解析。

---

## 目录结构

```
index.js              插件入口：注册 Agent 工具、一键卡片、Web API 与技能
core.js               核心逻辑：配置、工程发现、Git 分析、构建与打包
devserver.js          开发服务进程管理（启动/停止/重启、日志收集、状态）
host-api.js           Web 同源 API（仅本机 owner 可访问）
client.js             Web 界面（React，无外部依赖）
skills/release-patch.md  对话侧打包技能说明
cordis.patch.yml      插件声明
locale/*.json        国际化文案
icon.svg             插件图标
```

版本：1.0.0 · 配置与任务仅在本机处理。
