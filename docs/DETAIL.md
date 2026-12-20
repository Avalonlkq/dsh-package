# Release kit（发布打包工具）

在工作区内识别 Vue / Maven（含多模块）工程，按 git 改动把最近未发布的前后端与 SQL 改动打成一个生产发布 patch 包。

## 功能

- **工程识别**：扫描对话默认工作区（可配置），识别 `package.json` 含 vue/vite/nuxt 的前端工程与含 `pom.xml` 的 Maven 工程（含多模块）。
- **改动分析**：以「上次打包基线」为起点，合并已提交未打包的 commit 与工作区未提交改动，定位需要重新打包的子模块，并收集改动的 `.sql` 文件作为 DDL/DML。
- **构建**：前端 yarn 可用则用 `yarn build`，否则 `npm run build`（默认不偏袒 yarn）；后端 `mvn clean package -DskipTests -T 1C`。构建工具路径可手动指定，未指定则自动从 PATH 搜索。
- **打包**：前端产物先打成 `<name>-dist.zip` 再入包；后端收集 `target/*.jar`；连同 `.sql` 与 `manifest.json` 打成 `工程名-patch-yyyymmdd.zip`，默认输出到 `C:\Users\CageLee\Downloads`。
- **基线更新**：打包成功后把当前 HEAD 记为新基线，下次打包从新提交起算。
- **两种入口**：一键卡片（点击后后台构建，不阻塞对话）+ Agent 工具（可让 LLM 直接调用）。

## 工具

| 工具 | 用途 |
|:--|:--|
| `release_scan` | 只读扫描工程与构建工具 |
| `release_plan` | 只读分析改动，返回 `planId`、改动模块、SQL、包名与输出路径 |
| `release_build` | 执行构建与打包，传入 `planId`；成功后更新基线 |
| `release_config` | 查看/修改配置 |

## 配置

配置存于工作区 `ai-plan/release-kit/config.json`（首次运行自动生成）。可用 `release_config` 修改：

- `outputDir`：输出目录，默认 `C:\Users\CageLee\Downloads`
- `nameTemplate`：包名模板，默认 `{project}-patch-{date}`，支持 `{project}/{date}/{yyyyMMdd}/{timestamp}`
- `projectName`：工程名，默认取仓库根目录名
- `scanDepth`：扫描深度，默认 6
- `baselineRef`：默认基线（commit/tag），为空则使用上次打包记录
- `toolPaths`： `{maven, yarn, npm, git, zip}`，留空则自动搜索
- `backendCommand`：后端命令，默认 `clean package -DskipTests -T 1C`
- `frontendBuildScript`：前端构建脚本，默认 `build`

## 卡片

模型在识别到「打包」意图时输出 `action-card` 块提交 `release_build_patch` 卡片，用户点击 Build 后后台构建；失败可从原卡片重试。

## 限制

- 仅处理工作区内的 git 仓库；非 git 工作区只统计未提交改动文件。
- Java 工程需为 Maven（`pom.xml`）；Gradle 未在范围内。
- 前端产物目录固定为 `dist`。
