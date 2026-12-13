# Windows 构建、安装与更新

## 构建和打包边界

`electron.vite.config.ts` 分别构建主进程、preload 和 renderer。搜索 Worker 独立构建。提示词、AI 资源与许可证由 `electron-builder.yml` 配置复制。该文件管理 Windows x64 应用目录、ASAR、fuses 和原生依赖过滤，应用身份为 `com.qings.app`。

应用版本以 `package.json` 的 `appVersion` 为准。`scripts/package-windows.cjs` 将它交给 Electron Builder 写入产物的标准 `version` 字段，再通过 `scripts/packaging-tools.cjs` 查找固定版本 Velopack，将应用目录打成更新产物。工具版本见 `.config/dotnet-tools.json`。标准构建通过 `npm run setup:packaging` 还原工具，再由 `npm run dist:win` 输出版本目录。`npm run dist:dir` 复用应用目录构建。已有本地运行时和匹配 vpk DLL 时由打包脚本发现，也可通过 QINGS_DOTNET 与 QINGS_VPK_DLL 指定工具。

| 产物 | 用途 |
| --- | --- |
| `Qings-<version>-Setup.exe` | 带目录选择的 Windows 安装入口 |
| `com.qings.app-<version>-full.nupkg` | Velopack 完整安装和更新包 |
| `releases.win.json`、`assets.win.json` | 版本、包文件和资产清单 |
| `README.txt` | 安装、更新和卸载说明 |

产物位于 `dist/releases/<version>/`，完整包与清单使用原文件名发布。安装器通过 `scripts/build-windows-installer.cjs` 装配 `build/windows-installer/` 的界面和原始 Velopack 入口，再执行完整性标签收尾。

## 安装与发布

`.github/workflows/build.yml` 在推送到 `master`、以 `master` 为目标的 PR 或手动触发时运行。工作流使用现有打包脚本检查类型、应用包依赖、Electron fuses 和安装目录布局，将 Windows x64 安装包上传至对应运行的 Artifacts。工作流权限为 `contents: read`，运行时可以使用 `repository.url` 占位值。两个工作流均安装 .NET 10 SDK 与 Velopack 所需的 .NET 8 运行时。

首次安装要求可用的本机普通目录。已有安装复用原安装位置，避免另装副本或降级。安装、卸载先检查应用进程已退出。包装 EXE 校验内嵌原始安装器并在当前用户专属临时目录运行，实际文件替换和卸载交给 Velopack。项目正文与会话位于项目目录，应用的机器标识及上次项目目录位于 Electron userData。[Velopack Windows 安装布局](https://docs.velopack.io/packaging/operating-systems/windows)

`package.json` 的 `repository.url` 是客户端和发布脚本使用的 GitHub 仓库入口。占位值使客户端显示暂无新版。`.github/workflows/release.yml` 比较每次推送到 `master` 前后的 `appVersion`。首次推送或版本上升时，构建推送末尾的提交。版本相同时跳过正式发布，版本降低时报告错误。版本标签和手动运行也可直接触发同一发布流程。

发布工作流串行排队。通过测试与打包后，`scripts/github-release.cjs` 查询当前 Latest，创建草稿并上传完整产物。版本高于当前 Latest 时标为 Latest。较低版本晚完成时作为历史版本发布。发布脚本拒绝覆盖现有 Release，发布 token 只在工作流的发布步骤提供。

发布新版只需改 `appVersion`，提交后推送到 `master`。源码中的私有 npm 项目省略 npm 自身的 `version` 字段，`package-lock.json` 记录 `npm ci` 所需的依赖版本。

## 客户端更新

`src/main/desktop/app-update.ts` 拥有候选、已验证文件、更新状态及提醒版本。查询最新公开 Release 后将下载源固定到选中 tag，验证应用身份、版本和清单，再按大小及摘要校验完整包。仓库不存在或暂无发布时显示暂无新版。手动更新失败时通过统一弹出通知提示。最新 Release 查询使用匿名 GitHub REST API，GitHub 按出口 IP 计算主额度并定期重置。429、带有额度耗尽或重试响应头的 403，以及响应明确说明限流的 403 会显示限流提示。其他 403 显示一般检查失败提示。手动确认下载后才有可重启的候选。[GitHub REST API 额度规则](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)

下载期间，主进程通过更新状态同步 Velopack 回调提供的百分比，设置重新打开时可读取当前进度。下载操作结束时清除进度。只有下载并校验成功后才允许保存并重启更新。[Velopack JavaScript 下载接口](https://docs.velopack.io/reference/js/UpdateManager#downloadupdateasyncupdate-progress)

窗口启动后安排一次延迟检查，手动检查可替代该次自动检查。发现新版时发送非模态提醒，同版本的查看或忽略状态持久化。左侧导航栏在存在可用或已就绪版本时显示更新入口，点击打开设置的关于页面；忽略提醒不隐藏此入口。更新安装经过工作台的保存和任务退出流程。[关闭流程](desktop-security-design.md)

## 验证

`verify:packaged-dependencies` 和 `verify:fuses` 检查实际应用包和 Electron 开关。 `verify:windows-installer`、`verify:installer-paths` 和 `verify:velopack-engine` 检查安装入口、目录、安装更新和卸载边界。 `verify:github-release` 检查推送版本判定、预检、完整资产、草稿发布顺序和 Latest 选择。 `verify:app-update` 与 `verify:app-update-ui` 检查候选校验、错误、提醒、下载进度和重试。线上发布和应用包双版本安装需各自的实际环境验证。
