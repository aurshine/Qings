# Qings 脚本使用指南

## 准备与运行

在仓库根目录使用满足 [package.json](../package.json) 中 `engines.node` 的 Node.js，先运行 `npm ci` 安装锁定依赖。它会通过 `postinstall` 安装 Electron 运行时并准备应用的原生依赖。单独补装 Electron 可运行 `npm run install:electron`。

使用 `npm run <命令>` 执行 npm 脚本，使用 `npm run <命令> -- <参数>` 向脚本传参。`package.json` 的 `scripts` 定义实际命令和运行器。映射到 `electron` 的界面或原生检查需要可运行 Electron 的桌面环境。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动支持热重载的 Electron 开发环境。 |
| `npm run typecheck` | 检查 Node/Electron 和 renderer 两套 TypeScript 项目。 |
| `npm run build` | 将生产构建输出到 `out/`。 |
| `npm run preview` | 构建并启动生产版本。使用 `npm run preview -- --skipBuild` 可预览已有构建。 |
| `npm run build:icons` | 重新生成 Windows 图标和 renderer 标记。更新图标后可运行 `npm run verify:branding` 检查资源。 |

## 旧作品离线迁移

从 0.0.54 升级时，先关闭 Qings，在已安装依赖的仓库根目录运行 [迁移脚本](../scripts/migrate-project.cjs)。每次指定一个作品根目录。第一条命令只预览，确认内容后再执行第二条。没有待转换项的作品可直接使用。

```powershell
npm run migrate:project -- "D:\作品\示例"
npm run migrate:project -- "D:\作品\示例" --apply
```

- `.llm.yaml` 清除未使用的默认思考档位，保留按模型设置的档位。已有预设频率保持原值，自定义转为标准档。移除自定义阈值与跨会话开关，保留学习总开关。启用学习后，另一会话开始对话时会触发学习。
- `pi/memory-work.json` 移除旧统计，保留待处理轮次、原有长度估算和暂存笔记。脚本不改动稿件、草稿、长期记忆或聊天记录，也不处理更早的目录布局。
- 脚本先校验全部转换结果，再将待改文件的原件按相对路径备份到作品内的 `.qings-backup-*` 目录，逐文件原子替换。备份可能包含明文密钥、登录令牌和笔记，请妥善保管。重复执行会跳过已转换的文件。若中途写入失败，可排除故障后重跑。若要撤回，关闭应用，将该次备份按相对路径复制回作品目录，确认不会覆盖之后的新修改。

## 按改动选择验证

提交前运行 `npm run typecheck`、`npm run build` 和下表中受改动影响的检查。涉及交接、IPC 安全、存储、Electron fuses 或写作工作流时，运行对应的专项检查。源码入口见 [开发索引](development-index.md)。

| 改动范围 | 命令 |
| --- | --- |
| 启动、窗口安全、单实例、IPC 桥接 | `verify:app-startup`、`verify:window-security`、`verify:single-instance`、`verify:trusted-ipc` |
| 旧作品离线迁移 | `verify:project-migration` 使用临时作品验证预览、备份、频率转换、队列保留、损坏文件拒绝写入、重复运行与日志脱敏。另跑 `verify:llm-config` 和 `verify:background-memory`。 |
| 项目授权、切换、释放、关闭 | `verify:project-identity`、`verify:project-lifecycle`、`verify:window-close`、`verify:window-close-ui` |
| 资源声明、磁盘读取、改名顺序、提交、修订版本 | `verify:vfs`、`verify:atomic-write`、`verify:project-identity`。覆盖 `vfs/` 挂载、提交路径边界、挂载期间的外部修改、条件读取和过期保存拦截。 |
| 项目缓存清理 | `verify:vfs`、`verify:project-identity`、`verify:app-update-ui`。覆盖未声明文件和子树、损坏或缺失的声明、链接边界、仍被引用的快照、项目授权和确认反馈。 |
| 文件侧栏、文件树、文稿、名称和分区正文搜索、统计 | `verify:vfs`、`verify:vfs-ui`。检查搜索和统计线程暂停时的并发保存、保存前后的统计快照、外部改稿刷新与草稿保留、跨目录插入和分区根目录拖放、排序失败时的移动回滚、单次排序的刷新次数、统计失败时的目录更新与恢复、树内过滤、折叠及滚动恢复和命中定位。 |
| 幕后企划、可编辑文件夹、右栏企划编辑 | `verify:vfs`、`verify:vfs-ui`、`verify:display-performance`、`verify:document-sessions` |
| 项目记忆 | `verify:background-memory` 验证主会话不依赖关键词即可写入记忆、手动写入取消后台学习、合批、作者输入计数、预设频率触发、手动学习、会话切换、恢复、成稿上下文和取消，`verify:memory-extractor` 验证 Mastra、标题与记忆的任务路由及实际思考参数，`verify:light-novel-memory` 验证暂存、转正、遗忘、角色声线范围、证据校验、专题读取与更正。另跑 `verify:vfs`、`verify:vfs-ui`、`verify:pi-conversation`、`verify:memory-evaluation`，真实模型评测用 `evaluate:memory` |
| Skill 管理、内置刷新、阅读、发现 | `verify:skills`、`verify:pi-skills`、`verify:vfs-ui` |
| 小说风格分析与风格档案 | `verify:skills`，真实模型评测用 `evaluate:skill-routing` |
| 正文批注的右键创建、右栏输入与取消、切换页签保留草稿、行内定位、重载恢复、外部修改、失联保留、批量删除与取消、多条交接与发送快照 | `verify:vfs-ui`、`verify:chat-mention-ui`、`verify:document-sessions` |
| Markdown 虚拟路径跳转 | `verify:chat-message-ui` 检查用户消息、回复、单行、行范围及无效行号，`verify:vfs-ui` 检查搜索卡片与跨分区链接定位、范围首行的空选区、Skill 编辑和阅读模式。 |
| 编辑、源文件换行符、滚动条、恢复草稿、选区、阅读 | `verify:live-markdown-editor`、`verify:document-sessions`、`verify:chat-mention-ui`、`verify:reading-interactions`、`verify:display-performance`。检查保存期间继续编辑、草稿写入失败后保留上次快照、新地址独立恢复、未修改文稿切换时的写入和通知、长文稿非正文更新时的全文读取次数。 |
| 工作台布局、光标恢复、侧栏折叠、项目名称、外观、设置中的排版预览与正文同步、偏好持久化、文档位置 | `verify:project-ui-state`、`verify:vfs-ui`、`verify:workbench-design` |
| 应用主题、公共控件、错误通知、编辑器主题 | `verify:ui-system`、`verify:vfs-ui`、`verify:live-markdown-editor`、`verify:manuscript-diff-ui`、`verify:window-close-ui` |
| 错误通知、恢复控件、本地诊断日志 | `verify:app-update-ui`、`verify:vfs-ui`、`verify:window-close`、`verify:tool-output-ui`、`verify:debug-log` |
| 作品背景上传与拖放、主题筛选与跟随、一次匹配、预设及细调、鼠标与键盘构图、宽窄预览、重载与参数校验、黑白背景下的正文对比度 | `verify:vfs-ui`、`verify:project-ui-state`、`verify:image-assets`、`verify:ui-system` |
| 聊天运行、原生会话、固定会话提示、分支、附件 | `verify:pi-conversation`、`verify:pi-sessions`、`verify:system-messages`、`verify:chat-lifecycle`、`verify:chat-branches`、`verify:chat-images`、`verify:chat-errors`、`verify:chat-state`。`verify:project-identity` 检查同窗口搜索取消与不同窗口隔离。覆盖仅刷新会话标题时避免重复搜索、会话正文搜索的用户原文、回复、分支隔离与思考和工具内容排除，片段高亮及跨会话和同会话消息定位，多会话并行和独立停止、切回草稿、编辑和重试时保留草稿、版本切换定位、复制反馈、防止重复建分支、工具执行后追加输入、未交付消息恢复、独立分支历史与图片隔离、通知异常、指数退避、自动重试和失败片段投影、轮次收尾、上下文去重、压缩和分支重开。 |
| 聊天消息展开、收起与滚动，跨主题检查消息下方的操作栏及分支入口，全页及伴随栏的时间线和操作布局 | `verify:chat-message-ui`、`verify:chat-usage-ui`。后者也覆盖新会话布局、生成期间编辑草稿和发送与停止按钮的切换、输入框下方的统计和占用提醒、详情弹层的方向和焦点、流式用量和输出速度更新，阶段等待计时与重置，以及重试卡片的进度。 |
| 聊天虚拟路径补全、选区引用、添加上下文菜单与引用移除 | `verify:chat-mentions`、`verify:chat-mention-ui`、`verify:project-identity` |
| 聊天图片上传、粘贴、`@/images`、预览、行内引用 | `verify:chat-images`、`verify:chat-mentions`、`verify:chat-mention-ui`、`verify:chat-branches`、`verify:current-protocols` |
| 模型设置、辅助模型、ChatGPT、传输、缓存、用量、凭据 | `verify:llm-config`、`verify:model-catalog`、`verify:chatgpt`、`verify:pi-reasoning`、`verify:model-transports`、`verify:token-usage`、`verify:model-management-ui`、`verify:chat-usage-ui`、`verify:pi-caching`、`verify:api-keys`。`verify:llm-config` 覆盖目录读取配置次数、模型勾选来源、局部更新、无关字段保留和频率校验。传输检查通过回环服务覆盖自定义容量、输出上限、压缩阈值和思考请求。聊天用量检查覆盖切换模型后的窗口和档位菜单。`verify:chatgpt` 检查大图传输体积、分辨率及透明度保护、模型列表刷新退避、授权暂停、订阅窗口优先级及目录与运行时的窗口值，`verify:ui-system` 与 `verify:model-management-ui` 区分后台静默失败和手动刷新通知。 |
| 聊天上下文与提示词计数 | `verify:context-counting`、`verify:pi-sessions`、`verify:chat-usage-ui`。计数检查通过回环服务验证 OpenAI、Anthropic 和 Gemini 请求、缓存输入、提示变更、分支重开和失败回退。 |
| 辅助模型路由、标题生成、委派、用量归属、共享限流与退避 | `verify:pi-model-requests`、`verify:model-transports`、`verify:pi-subagents`、`verify:pi-conversation`、`verify:token-usage` |
| AI 设置页签、服务商工作区、模型表单 | `verify:model-management-ui`、`verify:ui-system`。覆盖任务独立列表、思考强度、学习频率与立即学习、宽窄布局、模型搜索、表单回填、保存失败后保留输入、思考档位的显式启用与关闭、下拉框键盘操作，以及账号和密钥操作。 |
| 提示装配、工具目录、子 Agent | `verify:system-messages`、`verify:pi-conversation`、`verify:pi-schemas`、`verify:tool-descriptions`、`verify:pi-subagents`。子任务验证使用本地回环服务核对请求、工具授权、模型回退、报告归属、全部失败、用量和停止。检查主会话请求可用 `export:system-prompt`，评估 Skill 选用可用 `evaluate:skill-routing`。 |
| Agent 资源读取与搜索 | `verify:vfs` 覆盖目录路径的末尾斜杠、目录正文、虚拟地址、分页和授权范围。工具说明和回执使用 `verify:tool-descriptions`、`verify:tool-result-projections`。 |
| 工具结果、停止边界、本轮文件差异及撤回 | `verify:tool-lifecycle`、`verify:tool-runtime-boundary`、`verify:tool-result-projections`、`verify:pi-subagents`、`verify:tool-output-ui`、`verify:manuscript-diff-ui`、`verify:vfs`。对照检查覆盖每轮一个版本、初始稿与新建文件、跨轮默认选择、两轮间另有编辑、快速切稿、两栏选择当前稿、宽窄布局、切换文件复用摘要、差异导航、中文段内增删替换、过期差异、冲突保护，以及侧栏和全屏聊天中的编辑与撤销。撤回检查涵盖确认、冲突反馈、目录声明、未保存草稿、批量提交失败和状态持久化。 |
| 后台检查与侧栏更新入口 | `verify:app-update`、`verify:app-update-ui`、`verify:vfs-ui`。检查同版本跳过清单、并发检查合并、差分选择与回退、侧栏原地下载、环形进度、写作焦点和重启入口。 |
| Windows 打包、更新与发布 | `verify:windows-installer`、`verify:app-update`、`verify:app-update-ui`、`verify:installer-paths`、`verify:github-release`、`verify:packaged-dependencies`、`verify:fuses`、`verify:branding`、`verify:velopack-engine` |

- **架构改动**运行 `verify:module-boundaries`、`verify:source-reachability`、`verify:current-protocols` 和 `verify:trusted-ipc`，分别检查模块依赖、源码入口可达性、当前协议与可信 IPC。
- **路径、命令或指南变更**运行 `npm run verify:project-docs`，检查 README、仓库规则、开发指南和系统文档中的相对链接、Markdown 标题锚点、实现路径、命令名及文档的 Git 归档规则，包括对 `development/` 和 `local-docs/` 的忽略规则和链接约束。提示装配使用 `verify:system-messages`，聊天输入与持久化元数据使用 `verify:current-protocols`。
- **应用启动**先运行 `npm run build`，再运行 `npm run verify:app-startup`。要验证打包后的入口，可传入资源目录，例如 `npm run verify:app-startup -- dist/win-unpacked/resources`。

## 离线提示导出与本机模型评测

运行 `npm run export:system-prompt` 以离线模拟请求导出实际装配的系统提示和工具声明。提示装配的自动验证由 `verify:system-messages` 等专用命令执行。导出默认使用内置 Skills、空项目记忆，输出到 `out/prompt-export/`。其中 `full-prompt.md` 便于阅读，`request-context.json` 保留捕获的请求上下文。使用 `--out`、`--project-name`、`--memory-file` 和 `--input` 可指定输出目录、项目名、记忆文件和本轮输入。

`npm run evaluate:memory` 与 `npm run evaluate:skill-routing` 使用合成项目调用本机模型。先设置 `QINGS_MEMORY_EVAL_URL` 为本机回环服务的 `/v1` 地址，再设置 `QINGS_MEMORY_EVAL_MODEL` 为模型 ID。命令默认运行整套用例，可在 `--` 后传一个用例 ID，或用 `--baseline-dir <目录>` 对照含 `prompts/` 和 `ai/` 的改动前快照。单个记忆用例可加 `--cold` 在无初始记忆、无学习对话的独立项目运行同一条最终请求，作为对照。记忆评测在每轮等待后台任务结算并记录记忆快照、错误和用量。基线中存在 `prompts/memory-agent.md` 时启用相应后台模板，缺少时评测旧的主会话维护方式。两套命令均支持 `-- --help`。

评测记录写入 `out/verification/<套件>/<时间戳>/`。按评分准则人工审阅模型行为。用例和评分方式见 [项目记忆评测](../scripts/fixtures/memory/rubric.md) 和 [Skill 路由评测](../scripts/fixtures/skill-routing/rubric.md)。

## Windows 打包、产物验证与发布

在 Windows 上准备 .NET 10 SDK 和 .NET 8 Runtime。先运行 `npm run setup:packaging` 还原仓库锁定的 Velopack，再运行 `npm run dist:win` 构建 x64 安装器和更新产物。版本取自 `package.json` 的 `appVersion`，产物位于 `dist/releases/<版本>/`。重打同一版本前先移走已有产物目录中的文件。只需要解包应用时运行 `npm run dist:dir`。

| 命令 | 前置条件与用途 |
| --- | --- |
| `npm run verify:packaged-dependencies` | 默认检查 `dist/win-unpacked/` 的 x64 产物依赖，含后台模板、Mastra Memory、显式生产依赖 `@mastra/core` 和其 `chat` 所需的 `remark-gfm`。可在 `--` 后依次传入解包目录和架构。 |
| `npm run verify:fuses` | 检查 `dist/win-unpacked/Qings.exe` 中的 Electron fuse 状态，需要先打包。 |
| `npm run verify:windows-installer` | 在 Windows 上检查安装器构建与完整性。 |
| `npm run verify:installer-paths` | 在 Windows 上运行安装目录界面探针，截图写入 `out/verification/installer-paths-*/`。传入 `-- --artifact <安装器路径>` 可追加对生成的安装器的验证。 |
| `npm run verify:velopack-engine` | 在 Windows 上使用 Velopack 构建测试包，验证安装、差分下载与应用、损坏差分回退、损坏完整包拒绝和卸载流程。 |
| `npm run verify:github-release` | 使用测试数据验证发布配置、差分基线、完整包与差分包校验和发布顺序。 |
| `npm run release:github` | 正式发布入口。`-- --preflight` 只校验发布配置。构建完整包之后，`-- --prepare-delta` 从上一版公开发布生成差分并更新本地产物清单，`-- --check` 校验本地产物。这三个选项都不会发布。正式发布由带 GitHub 写入令牌的 [发布工作流](../.github/workflows/release.yml) 执行。 |

安装器、更新产物和发布机制见 [打包设计](packaging-design.md)。

## 维护本指南

修改脚本入口、参数、前置条件、产物位置或验证覆盖时，同时更新本页。实际命令以 [package.json](../package.json) 和对应的脚本实现为准。新建确定性验证时沿用 `scripts/verify-<area>.cjs` 命名。维护后运行 `npm run verify:project-docs` 检查文档。
