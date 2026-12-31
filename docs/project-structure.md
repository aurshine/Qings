# Qings 项目结构

Qings 由 Electron 主进程、类型化 preload 桥和 React 界面组成。工作台负责组合功能和协调跨功能操作。资源、会话、模型设置分别通过自己的服务入口提供能力。

## 依赖方向

```mermaid
flowchart LR
  Workbench["React 工作台"] --> Features["文稿、幕后企划、记忆、Skill、助手、设置"]
  Features --> Bridge["preload · ElectronAPI"]
  Bridge --> IPC["可信 IPC · 项目授权"]
  IPC --> Desktop["桌面、窗口与挂载"]
  IPC --> Project["项目领域服务"]
  IPC --> Chat["会话与模型服务"]
  Desktop --> Project
  Chat --> Project
  Chat --> Sessions["会话存储"]
  Sessions --> Project
  Project --> VFS["VFS 与提交基础设施"]
```

`src/main/index.ts` 装配启动、资源配置、IPC 和窗口。`src/shared/` 提供数据和纯计算，供各进程共用。项目和会话存储可以调用原子写入、路径包含、哈希和日志等桌面基础设施。它们接受明确的项目根路径。LLM 服务使用同样的项目绑定，通过回调送出事件。`src/renderer/src/components/` 和 `src/renderer/src/hooks/` 提供通用 UI、文档会话和项目状态能力。应用构建与独立界面测试共用 `postcss.config.mjs` 的 Tailwind 插件，字体和扫描范围由 `src/renderer/src/styles/index.css` 定义。

## 主进程模块与公开入口

| 模块 | 职责与公开入口 | 协作方与详细设计 |
| --- | --- | --- |
| 桌面和项目身份 | `src/main/desktop/window.ts` 持有窗口和可信 IPC 注册。`src/main/desktop/project-context.ts` 提供挂载、授权、释放和版本化资源通知 | IPC 解析 ProjectRef 后调用领域服务。项目资源生命周期交给 `src/main/project/project-lifecycle.ts`。[桌面安全与生命周期](desktop-security-design.md) |
| IPC 与桥 | `src/shared/electron-api.ts` 定义 renderer 可调用的 `ElectronAPI`。`src/preload/index.ts` 发送具名请求并提供可独立解除的订阅。`src/main/ipc/` 转发授权后的操作并包装结果 | 资源写入由 `src/main/ipc/publish-resource-mutation.ts` 消费服务的变更结果。[桌面安全与生命周期](desktop-security-design.md) |
| VFS 与资源提交 | `src/main/project/vfs/index.ts` 提供资源查询与事务，`vfs/storage.ts` 映射固定分区并校验磁盘文件。`src/main/project/project-vfs.ts` 装配项目队列和领域校验。`src/main/project/project-commit.ts` 持有磁盘提交队列和恢复，已有文件的覆盖由 `src/main/desktop/replace-resource-file.ts` 执行 | 领域服务与获准的 Agent 工具统一消费。`ResourceMutation<T>` 描述业务结果及可选变更。[VFS 设计](vfs-module-design.md) |
| 文件树与文稿 | `src/main/project/file-tree-service.ts` 提供文件树、全 VFS 的直接目录成员、创建、移动、复制、删除、排序和定位。`src/main/project/manuscript-service.ts` 提供按摘要读取、正文保存、字面量搜索和另存 | `src/main/ipc/files.ts` 与 `src/main/ipc/manuscripts.ts` 对接文件面板和文稿页。`useManuscript` 根据条件读取结果刷新文档会话，也接收文件右键菜单的另存请求。[文档刷新](live-markdown-editor-design.md#刷新与保存) |
| 幕后企划 | 文件树、搜索和文档服务共同管理 /backstage 分区 | 与正文和记忆共用编辑工作区。[幕后企划](plot-design.md) |
| 长期记忆 | `src/main/project/memory-service.ts` 提供记忆批量变更和本轮简报读取 | 可选的后台学习在会话落盘后分批分析，`memory-work-store.ts` 保管待分析轮次引用、待验证的创作判断和学习统计，`memory-learning.ts` 通过项目记忆服务提交。记忆工作区通过文件树和文稿服务浏览、编辑主题，`conversation-turn.ts` 在每个用户轮次读取已提交的简报。[作品长期记忆](memory-design.md) |
| Skill 管理 | `src/main/project/skill-service.ts` 提供定义、参考资料、结构版本、调用开关和内置更新 | `src/main/ipc/skills.ts` 对接 UI，`src/main/llm/registry/skill-registry.ts` 对接本轮 Agent。[Agent、Skills 与子任务](agent-architecture.md) |
| 正文批注 | `src/main/project/annotation-store.ts` 读写项目批注，`src/shared/manuscript-annotations.ts` 定义快照 | `src/main/ipc/manuscripts.ts` 通过可信桥提供 `readAnnotations` 和 `saveAnnotations`，编辑器负责定位，助手在发送时取得快照。[正文批注](live-markdown-editor-design.md#正文批注) |
| 搜索和计数 | `src/main/project/search/project-search-service.ts` 提供有范围约束的正则搜索及字面量入口。`src/main/project/vfs-statistics.ts` 提供正文统计 | 侧栏、幕后企划和工具复用查询，搜索与统计从 VFS 正文快照读取。[资源检索与统计](resource-search-design.md) |
| 对话文件对比 | `src/main/project/turn-change-store.ts` 保存首尾快照，提供含虚拟资源显示路径的摘要、原文读取和历史清理 | `src/main/ipc/chat.ts` 审核项目授权，`TurnChanges.tsx` 打开 `TurnDiffViewer.tsx`，`FileComparison.tsx` 在同一窗口选择本轮原文、历史正文或当前稿，`TurnDiffEditor.tsx` 负责 Monaco 双栏显示和差异操作。工作台通过 `src/renderer/src/workbench/comparison.ts` 的 `ComparisonContext` 提供当前文稿会话，直接输入和局部恢复复用文稿保存流程。[资源提交与对话改动](resource-changes-design.md) |
| 项目缓存 | `src/main/project/project-cache-service.ts` 协调历史 Diff、恢复基线和未声明 VFS 资源的清理 | 项目 IPC 解析授权，提供活跃任务检查并发布历史清理事件。[清理未声明资源](vfs-module-design.md#清理未声明资源) |
| 项目名称、界面状态和资源资产 | `src/main/project/project-ui-state-store.ts` 提供项目名读写、UI 快照和字段更新。`src/main/project/project-background-store.ts` 与 `src/main/sessions/chat-image-assets.ts` 分别拥有背景和会话附件 | 工作台和聊天提示词读取同一项目名。界面通过项目和设置桥访问。图像校验共用 `src/main/project/image-asset.ts`。[主题与公共界面](qings-theme-design.md) · [桌面安全](desktop-security-design.md) |
| 对话服务 | `src/main/llm/conversation/index.ts` 提供生成、运行中追加输入、停止、任务查询、标题、会话列表、正文搜索（`ElectronAPI.chatSearchMessages`）、历史与工具详情、版本切换、独立分支会话、删除和附件入口 | `src/main/ipc/chat.ts` 和 `src/main/ipc/sessions.ts` 对接助手。`conversation-turn.ts` 装配每轮请求与初始提示词，`conversation-session.ts` 管理原生会话、提示词快照与分支。[AI 会话](ai-runtime.md) |
| 会话持久化 | `src/main/sessions/` 管理 Pi 会话文件、输入元数据与图片，派生 UI 历史、当前分支的输入用量和上下文指标。`chat-image-references.ts` 负责资产的会话编号与本轮引用校验 | 会话服务复用存储，renderer 读取 `ChatSession` 和展示事件。[AI 会话](ai-runtime.md) |
| 模型、凭据和用量 | `src/main/llm/models/model-settings.ts` 提供目录、配置、选择和 API 密钥操作。`src/main/llm/models/chatgpt-auth.ts` 持有 ChatGPT 账号流程和账号模型目录，`src/main/llm/models/chatgpt-reasoning.ts` 定义套餐模型的默认档位与目录声明映射。`src/main/project/llm-config-store.ts` 统一读写项目 AI 配置，`src/main/project/ai-settings-store.ts` 管理模型选择、辅助任务路由配置和记忆学习频率。`src/main/project/token-usage-store.ts` 管理项目账本 | 设置和聊天消费 Qings DTO。`src/renderer/src/modelProviders.tsx` 为聊天和 `src/renderer/src/features/settings/AuxiliaryModelsPanel.tsx` 提供共同的可选模型。凭据经 `src/main/desktop/secretStore.ts`，`src/main/project/model-config-store.ts` 校验 YAML 中的模型定义并生成 Pi 运行时输入。聊天 IPC 将调用用量及 Provider ID 写入项目账本，`src/renderer/src/features/settings/UsageSection.tsx` 通过 preload 读取用量并用项目模型目录展示服务商名称。[模型配置与用量](model-design.md) |
| Agent、工具与子任务 | `src/main/llm/prompt-composer.ts` 组装主提示，`src/main/llm/runtime/` 装配 Pi 和执行边界，`src/main/llm/registry/` 组装工具与 Skill 目录，`src/main/llm/tools/` 持有 schema、授权入口和业务回执，`src/main/llm/subagents/` 执行一次性只读子会话 | 子会话和 `conversation/model-requests.ts` 的标题生成共用 `models/auxiliary-model-router.ts`。 [Agent 装配](agent-architecture.md) · [工具结果与停止](tool-output-design.md) · [视听方法与转译](media-production-design.md) |
| 打包和更新 | `electron.vite.config.ts` 装配各运行入口，`electron-builder.yml` 负责应用目录，`scripts/package-windows.cjs` 生成安装与更新产物。`src/main/desktop/app-update.ts` 提供检查、下载和应用更新 | `build.yml` 上传 Actions 构建产物。`release.yml` 通过 `scripts/release-version.cjs` 检查 `master` 的版本变化，由 `scripts/github-release.cjs` 准备可选差分包并发布 GitHub Release。侧栏和设置共用 `useAppUpdate`，通过 preload 读取和订阅 `src/shared/app-update.ts` 定义的更新状态及下载进度，重启沿用关闭工作区流程。[构建、安装与更新](packaging-design.md) |

## 界面功能与协作接口

| 功能入口 | 工作台使用的接口和功能边界 |
| --- | --- |
| `src/renderer/src/features/editor/index.ts` | FileExplorer、WritingWorkspace 和 useManuscript 提供文件导航和正文编辑。useAnnotations 和 AnnotationPanel 管理正文批注。共享 DocumentSession 持有工作副本。[Markdown 编辑器](live-markdown-editor-design.md) |
| `src/renderer/src/features/editor/FileExplorer.tsx` | `useWorkspaceResources` 按项目和分区共享目录树及正文统计。正文、幕后企划和记忆共用文件树、[名称和正文过滤](resource-search-design.md)与分区内的新建操作。空白页通过当前分区的 `ExplorerActions` 复用文件栏的新建和打开项目操作。工作台只在文稿页提供项目切换和项目更名。 |
| `src/renderer/src/features/editor/BackstagePanel.tsx` | 正文右栏的企划导航和 Markdown 编辑，与主企划工作区共享文档会话 |
| `src/renderer/src/features/skills/index.ts` | SkillExplorer、SkillWorkspace 和 useSkillManagement 提供 Skill 列表、创建、默认正文阅读、资料切换、编辑及保存刷新。列表刷新按钮负责确认并触发内置 Skill 更新，资源变更事件驱动列表与文件重读 |
| `src/renderer/src/features/chat/index.ts` | `useChatNavigation` 协调会话列表和写作助手。`ChatDialog` 管理前台选择和后台会话，`ChatSessionPane` 按会话持有流式请求、草稿和待追加消息，前台显示时间线及输入框。聊天输入通过 `ElectronAPI.listResourceDirectory(path, projectRef)` 补全 VFS 路径。`chat-state.ts` 将从批注面板勾选的摘录和意见写入本轮用户消息。`MentionInput.tsx` 组装编辑器和发送内容，`mention-content.ts` 负责正文与引用的转换，`useChatImages.ts` 处理选图、粘贴附件和读取取消，`MentionSuggestions.tsx` 展示路径和 `@/images` 候选。待发图片和历史消息共用 `ChatImagePreview.tsx`。`chat-turn-context.ts` 准备本轮图片和选区。`src/renderer/src/features/chat/lifecycle.ts` 提供等待或停止该项目聊天的生命周期入口 |
| `src/renderer/src/features/settings/index.ts` | SettingsNavigation、AppSettings 和 AppUpdateButton 提供设置导航、项目外观、排版、模型、用量与更新入口。`TypographySection.tsx` 与编辑器通过 `useWritingPreferences` 共享项目排版偏好。`AISection.tsx` 管理模型服务、辅助模型和自主记忆三个页签。服务商详情通过 `ProviderModelsPanel.tsx` 管理模型列表与参数编辑。模型目录由 `src/renderer/src/modelProviders.tsx` 向设置与聊天共享 |

`src/renderer/src/App.tsx` 组合页面与侧栏。点击当前导航项切换左侧栏显隐，保留页面和文件树状态。切换到其他栏目时展开对应侧栏。工作台按批注标识将作者勾选的条目交给助手。`src/renderer/src/workbench/` 协调项目退休和窗口关闭。功能间协作使用工作台回调或明确的只读入口。主题 ID 和定义以 `src/shared/app-themes.ts` 为准，项目存储用它校验外观偏好。`useProjectAppearance` 管理作品背景与外观偏好，`useProjectAISettings` 独立加载和更新项目 AI 设置。`src/shared/project-ui-state.ts` 定义可保存的参数与数值边界，主进程校验后按字段合并。开启主题跟随或主动匹配时，由渲染进程的 Worker 从图片中选择内置主题。工作台用 `useAppTheme` 将主题应用到文档根元素，公共控件、Markdown 和弹层继承同一组变量。文件对比通过 Monaco 适配器读取同一主题。[主题与公共界面](qings-theme-design.md)

界面操作失败通过 ToastProvider 显示。功能通过 showError 提交操作名称和可选诊断。DocumentSession 的观察入口负责报告编辑与自动保存故障，编辑器保留恢复操作。主窗口创建前的启动失败通过原生对话框简短提示。[主题与公共界面](qings-theme-design.md)

## 关键调用链

1. **打开或切换项目** → 工作台经 preload 请求切换 → 桌面层规范化物理根 → project-lifecycle 恢复待提交事务并挂载 VFS → 桌面层签发或复用 ProjectRef。旧项目等待自己的聊天、工作副本、配置和缓存收尾，再请求释放。
2. **读取或保存资源** → 功能经 ElectronAPI 请求 → 可信 IPC 解析 ProjectRef → 领域服务校验路径、资源类型和版本 → VFS 按当前磁盘声明读取或提交 → IPC 回传快照或领域结果。需要发布的改动附带 ProjectRef、resourceId 和 revision，界面依据项目与资源身份刷新。
3. **生成聊天** → conversation 入口绑定固定项目与会话 → 轮次加载模型、最新已提交的记忆简报、会话固定提示和获准工具 → ConversationSession 驱动 Pi 并持久化原生历史 → stream-events 投影为 Qings 事件。`chat-run.ts` 等待已开始的工具并负责会话和改动记录收尾。 [会话运行](ai-runtime.md#流式事件与收尾)
4. **AI 编辑与审阅** → 工具验证能力并通过项目 VFS 修改 → 资源提交成功后通知本轮记录回调 → 对话结束时保存有净改动的文件前后快照 → 聊天按请求 ID 查询左右对比。
5. **关闭或应用更新** → 桌面层通过 `src/main/ipc/app.ts` 和窗口关闭事件协调 renderer 收尾 → 工作台可确认停止任务并排空文档与配置写入 → 主进程等待项目资源队列 → 关闭窗口或应用已验证的更新包。

## 边界与状态归属

- 项目挂载和事件 revision 由主进程持有。renderer 使用 ProjectRef 和虚拟路径，工作副本的未保存内容留在 DocumentSession。
- VFS 原文和目录声明决定资源存在性、内容和顺序。项目提交层持有落盘与恢复权威。聊天界面读取轮次前后状态，通过可信 IPC 发起资源撤回。撤回服务使用 VFS 校验候选，并共同提交资源及撤回状态。[资源提交与对话改动](resource-changes-design.md)
- 原生会话树和选中分支由 Pi 持有。会话服务控制运行和业务收尾，共享展示结构定义布局所需的事件、消息和用量。
- 模型配置、项目 UI 偏好、凭据及会话附件各有自己的存储入口。更新候选和校验状态由桌面更新服务持有。

接口调整同步更新参数、返回值、错误、提交和通知语义，以及受到影响的调用方与验收。保持契约时可以替换模块内部的实现。界面入口采用 React 组件与 Hook，替换渲染框架需要调整工作台的组件接入层。跨进程数据和主进程领域调用独立于界面框架。

模块划分借鉴 VS Code 的工作台贡献入口和文件服务，由 Qings 现有的 TypeScript 模块、显式回调与提交结果落实。[VS Code 源码组织](https://github.com/microsoft/vscode/wiki/Source-Code-Organization) · [文件服务实现](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/services/workingCopy/common/workingCopyFileService.ts)

实现位置见 [开发索引](development-index.md)。回归命令和架构验证见 [脚本使用指南](scripts-guide.md#按改动选择验证)。
