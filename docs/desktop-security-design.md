# 桌面边界、项目生命周期与窗口

## 启动与窗口

`src/main/index.ts` 处理安装钩子和单实例锁，随后装配 renderer 协议、提示词、AI 工具配置、VFS 模板、可信 IPC 和应用窗口。`src/main/desktop/window.ts` 管理单实例锁、已登记窗口与唤起行为。renderer 完成外观准备后经窄桥报告主题就绪，窗口同时等待 Electron 的 ready-to-show。

生产 renderer 由 `qings://app` 协议提供。资源读取经过规范化与包含检查。窗口开启 contextIsolation、sandbox 和 webSecurity，关闭 Node 集成与 webview。导航只允许受信任页面，外部 HTTP(S) 链接交给系统浏览器。受信任 IPC 按登记的 WebContents、主 frame 和来源校验。[Electron 安全模型](https://www.electronjs.org/docs/latest/tutorial/security)

## preload 与项目身份

`src/shared/electron-api.ts` 定义跨进程方法和数据，`src/preload/index.ts` 暴露具名功能调用，事件订阅剥离 Electron 对象并返回清理函数。`src/main/ipc/` 的处理器在可信窗口检查后解析 ProjectRef，再将已授权的物理根传给领域方法。普通资源地址为虚拟地址，输入的物理路径仅在选择和切换项目等明确入口接受。

`src/main/desktop/project-context.ts` 以 ProjectRef 为键，在同一条挂载记录中保存真实目录、通知 revision 与在途释放任务。快照和变更通知使用原请求的 ProjectRef。打开路径先解析真实目录，由 `src/main/project/project-lifecycle.ts` 恢复待处理提交并挂载 VFS，再签发或复用 ProjectRef，记录上次目录。资源准备成功是签发条件。跨项目结果和通知携带身份，消费方依据项目与资源身份接纳。[VFS 设计](vfs-module-design.md)

`src/renderer/src/workbench/project-lifecycle.ts` 切换后为旧项目排空聊天、文档、配置和缓存，再请求主进程释放。主进程确认该项目的聊天已结束，释放期间暂停接收新操作，等项目提交队列完成后关闭资源。释放成功时丢弃该项目的会话对象并撤销授权。同一项目的在途释放可以合并，重新打开等待在途释放。

## 关闭与更新

窗口关闭和应用更新共用 `app:closeRequested` 事件。`src/main/ipc/app.ts` 处理更新请求和 `app:completeClose`，负责等待项目资源排空并在应用更新前复查活跃任务。关闭请求由 `src/renderer/src/workbench/useWorkspaceClose.ts` 查询活跃任务并按需确认。确认后收尾编辑输入、停止聊天调度并等待已开始的工具、排空文档与配置，再通知主进程完成关闭。恢复稿为正式保存失败时提供耐久保障。在无法持久化编辑时保留窗口和重试入口。更新重启复用该流程，应用已校验的候选包后完成关闭。[安装与更新](packaging-design.md)

## 文件、资产与日志

`src/main/project/project-path-guard.ts` 和 `src/main/desktop/path-containment.ts` 负责路径包含、路径类型与链接检查，原子写入由 `src/main/desktop/atomic-write.ts` 提供。背景图和聊天图片由各自存储管理，图片格式、尺寸及字节限制由 `src/shared/image-limits.ts` 和 `src/main/project/image-asset.ts` 统一。API 密钥和 ChatGPT 登录记录经 `src/main/desktop/secretStore.ts` 访问，项目凭据入口与可显示状态分开。[模型配置与凭据](model-design.md)

`src/main/desktop/debug-log.ts` 使用异步项目上下文写入项目日志。明确无项目时写控制台。文件按北京时间分日、按大小分卷，保留含当天的 30 天。日志清理失败保留诊断，敏感字段通过既有脱敏机制处理。

## 验证

`verify:app-startup`、`verify:single-instance`、`verify:window-security`、`verify:trusted-ipc` 检查启动和跨进程安全。`verify:project-identity`、`verify:project-lifecycle` 检查授权、项目隔离和释放。`verify:window-close`、`verify:window-close-ui` 检查关闭收尾、竞态、焦点和失败重试。图像及日志使用 `verify:image-assets`、`verify:chat-images`、`verify:debug-log`。
