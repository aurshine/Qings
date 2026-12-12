# AI 会话运行

## 入口与协作

| 入口 | 输入与结果 | 负责模块 |
| --- | --- | --- |
| `chat`、`abortChat`、`hasRunningChats` | 授权项目、当前用户轮次、模型标识与事件回调。停止等待已启动任务和收尾 | `conversation/chat-run.ts` |
| `listChatSessions`、`loadChatSession`、`setChatSessionTitle`、`deleteChatSession` | 项目及会话 ID，返回会话摘要、展示快照或操作结果 | `conversation/index.ts` 和 `sessions/` |
| `readChatToolText` | 项目、会话和工具调用 ID、读取结果项序号、文本偏移，以及可选的子步骤调用 ID。分页返回当前分支中该次读取记录的原文 | `conversation/index.ts` 和 `sessions/pi-session-projection.ts` |
| `forkChatBranch`、`selectChatBranch` | 当前用户消息的原生 ID 或目标分支 ID，返回所选分支的展示快照 | `conversation/conversation-session.ts` |
| `releaseProjectConversations` | 桌面层在项目释放成功时丢弃该项目的会话对象 | `conversation/conversation-session.ts` |
| `saveChatAssets` | 绑定项目和会话的上传图片 | `sessions/chat-session-store.ts`、`sessions/chat-image-assets.ts` |
| `generateChatTitle` | 首条用户输入和当前对话模型标识，经辅助模型路由返回有效标题或失败诊断 | `conversation/model-requests.ts` |

调用从 `src/main/ipc/chat.ts` 和 `src/main/ipc/sessions.ts` 进入 `src/main/llm/conversation/index.ts`。IPC 将 ProjectRef 解析为授权项目根。会话按项目根与会话 ID 管理，当前轮次通过 `AiChatParams` 和 `ChatTurnInput` 提交。主进程校验当前用户输入、会话状态和请求 ID，历史由会话日志重建。跨进程 DTO 定义在 `src/shared/ai-contracts.ts`、`src/shared/app-contracts.ts` 和 `src/shared/electron-api.ts`。

`chat-run.ts` 持有活跃请求和本轮文件改动记录。`conversation-turn.ts` 每轮装配项目模型和已授权工具，读取一次已提交的项目记忆简报。`ConversationSession` 在首次准备时用原生 SessionManager 的 `qings.system_prompt` 条目保存主模板、项目名和自动发现的 Skill 目录，重开和同一会话的分支复用这份固定配置。`runtime/pi-agent-runtime.ts` 按模板渲染请求，Pi 执行模型和工具循环并管理上下文压缩，执行结束即释放本轮运行时。 [Agent 装配](agent-architecture.md) · [项目长期记忆](memory-design.md)

## 持久会话与编辑分支

- `sessions/pi-session-store.ts` 持有 `pi/sessions/` 的路径和原生 SessionManager 读写。Pi 消息、分支、响应、工具结果、用量和压缩记录进入同一日志。Qings custom entries 保存请求与输入来源、附件元数据、分支选择、固定提示词的 API 计数、业务错误和轮次终态。
- `sessions/pi-session-projection.ts` 从原生树生成只读 `ChatSession`。用户消息、分支和改动审阅沿用原生 entry ID 与请求 ID。编辑或重试切回原用户轮次之前，新输入进入新的分支。`qings.selection` 记录待替换轮次，重开也可以核对原轮次的附件范围。版本比较在当前路径之外存在日志条目时执行。生成期间拒绝分支切换。
- 通过「添加上下文」菜单添加图片，或在聊天输入框粘贴剪贴板图片。两种方式共用附件预览、格式和大小校验。纯文本粘贴沿用编辑器。新图保存至 `chat/assets/<sessionId>/`，提交时用资产 ID 引用。引用历史资产时直接读取原文件，删除会话时一并删除该会话的图片目录。
- 待发缩略图和历史图片按原比例显示，点击图片或已发送消息中的图片标签可打开预览。待发缩略图只显示图片和删除按钮。通过 `@` 候选在光标处插入带资产 ID 的引用。待发图沿用「图 N」格式，从会话下一编号起按添加顺序编号，移除附件时更新其余待发图的编号。发送后，同一资产跨轮次和分支沿用首次分配的编号。候选来自当前分支和本轮附件，编辑时的历史候选取被替换轮次之前的消息。`qings.input` 保存正文片段、附件资产和显示信息，编辑与重试可恢复各个引用位置。
- 主进程验证本轮资产属于当前会话以及允许的分支，重试或编辑可复用源消息的图片。新资产按附件顺序分配编号和写入元数据。发给模型的图片按首次引用顺序排列，正文未引用的附件放在后面。同一资产在本轮只发送一个图像块。Pi 调整图像后，Qings 通过 `message_end` 把正文使用的 `〔图 N〕` 标签插到对应图像块之前，再由 Pi 写入原生日志。图片不可用、超限、模型无视觉输入或预处理缺图时，提示失败并阻止发出本轮不完整的模型请求。
- 输入 `@` 可查看 VFS 根分区、选区和聊天图片目录 `@/images`。点击图片目录或按 Enter、Tab 进入，还可直接输入 `@/images/`。目录从当前聊天的可引用附件和草稿读取图片，支持按图号或文件名筛选。选中图片会插入带资产 ID 的引用。新聊天的目录从空列表开始。VFS 路径继续按名称开头和包含匹配筛选，点击或按 Enter 引用候选，按 Tab 或点击展开箭头进入目录。路径含空白或 `@` 时自动加引号，例如 `@"/fiction/第一 卷/开场.md"`。
- 消息携带完整虚拟路径，资源正文由本轮获准的工具按需读取。`@selectedText` 在发送时将选区的来源虚拟路径、文字与一基正文行范围冻结在本轮用户输入的 `<SelectedText path="..." offset="..." limit="...">` 中。缺少来源路径时需重新选择。重试复用快照，具体写权限由宿主执行。
- 全页和文稿伴随栏共用时间线。作者消息靠右显示，已发送的正文选区可展开查看快照。助手 Markdown 回复沿阅读栏左侧排版，工具结果在对应记录内展开。消息操作位于署名行，支持悬停、键盘聚焦和触屏。全页从左侧列表选择会话，伴随栏从顶栏切换。
- 全页和伴随栏的输入框始终位于底部。新会话隐藏统计行并保留其空间，显示统计时输入框位置不变。多行草稿达到高度上限后单独滚动。工具栏左侧的「添加上下文」菜单可引用项目文件和当前选区，引用可预览或移除。发送时将草稿中尚未行内引用的项目追加为 `@` 引用。需要指定位置时可直接在正文中输入 `@`。
- 工具栏右侧提供模型、思考档位和发送或停止按钮。请求受理后，生成期间可编辑下一条草稿，草稿不会自动发送。
- 输入框下方显示平均输出速度、会话累计消耗、缓存命中率和当前分支的上下文占用。占用达到 80% 时进度环变色。窄栏优先显示累计消耗和上下文占用，其他统计可在累计用量详情中查看。两个详情入口分别打开弹层，切换项目、会话或模型时关闭弹层。
- 压缩窗口参数由 `runtime/constants.ts` 管理。主轮次用会话标识与短缓存，压缩和子任务关闭缓存。原生模型用量、当前分支上下文估算以及跨会话账本各有独立的统计范围。 [模型配置与用量](model-design.md)
- 标题生成的 15 秒总期限覆盖模板准备、候选调用和重试，候选请求分配各自的尝试时间以留出回退机会。全部尝试失败后，当前会话使用首条消息摘要并提示生成失败。

## 流式事件与收尾

`conversation/stream-events.ts` 将 Pi 事件投影为 Qings 文本、思考、工具、压缩、阶段和主模型请求状态。渲染层使用 `src/shared/chat-projection.ts` 更新临时展示，终止后刷新会话快照。实时上下文指标在日志边界和压缩状态变化时更新，同一位置的重复事件合并。

`sessions/pi-context-usage.ts` 使用当前分支的最近有效主模型响应展示「最近一次输入」，数值包含缓存输入。Pi 的分支投影提供「当前上下文」估算，已发生压缩且尚无压缩后的有效响应时 token 数为 `null`。选中另一模型后，面板等待该模型的用量更新。`qings.context_breakdown` 在当前分支记录系统状态摘要、模型和分项计数。重开或切分支时查找匹配该分支系统状态与模型的计数。 [API 计数口径](model-design.md#提示词与工具计数)

对话时间线以状态卡片显示 Pi 为主模型安排的自动重试。同一次恢复过程中的多次尝试更新同一张卡片，结束后保留结果。重试期间沿用「停止生成」操作。卡片随 `qings.model_retry` 记录保存在当前分支的原生会话日志中，重开可查看终态。未收尾的运行重开时显示「已中断」。开始重试时，临时展示移除失败请求的正文和思考片段，历史投影按 Pi 的上下文省略记录隐藏这些片段。

顶栏的「平均输出」使用最近一次主模型请求返回的输出 token 数除以 Pi 记录的请求时长，计入首段输出前的等待。请求结束后才有读数，缺少计数或时长时隐藏。会话快照从当前分支的原生响应恢复该读数。

流式聊天与非流式评测共用轮次收尾。宿主按模型累计用量，结束时分别保存用量、文件改动和会话终态，再释放活跃请求。聊天事件和资源通知发送失败时记录诊断，持久化和停止等待继续收尾。准备失败由请求直接返回错误。

停止中止主模型与工具调度。已经进入执行的工具持有独立信号，收到正常结果后完成会话和本轮文件改动的持久化。终态为 `completed`、`stopped` 或 `failed`，此前成功提交的文件修改仍可在改动审阅中查看。失败信息脱敏后交给渲染器的统一弹出通知，界面使用简短文案。历史投影收录最终失败，Pi 日志保存原生重试轨迹。重新打开会话时可查看运行状态，ChatGPT 用量耗尽时提供用量管理入口。渲染器的 `features/chat/lifecycle.ts` 提供窗口与项目切换所需的等待入口。 [工具运行细节](tool-output-design.md)

## 验证

- `verify:pi-conversation`、`verify:pi-sessions`、`verify:chat-errors` 检查真实 SDK 会话、分支、停止、收尾和历史投影。
- `verify:current-protocols`、`verify:chat-images`、`verify:chat-mentions` 检查当前输入、资产隔离、选区快照、图片标签和模型请求字节的绑定。`verify:chat-mention-ui` 检查路径导航、选区交接、图片粘贴与预览、同名图选择和引用恢复。
- `verify:chat-lifecycle`、`verify:chat-branches`、`verify:chat-usage-ui` 检查界面状态、分支和用量展示。
- `verify:pi-model-requests`、`verify:model-transports` 检查标题单条用户模板、输入转义、输出预算和停止期限。

Qings 复用 Pi 的原生会话树与模型运行接口，具体版本由 `package.json` 和锁文件控制。测试模型用于核验装配和持久化契约。 [Pi SDK](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/sdk.md)
