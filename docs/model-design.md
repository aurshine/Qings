# 模型目录、账户与用量

## 服务入口

`src/main/ipc/settings.ts` 解析已授权的项目后调用 `src/main/llm/models/model-settings.ts`。 `readProjectModelCatalog(root, mode)` 返回 `src/shared/model-catalog.ts` 的 `ProviderView[]`，mode 为 `local` 或 `refresh`。模型配置读取和更新使用 `src/shared/model-configuration.ts` 的 `ProviderConfiguration`。模型选择和每模型思考档位使用 `AISettingsState`。ChatGPT 账号入口由 `chatgpt-auth.ts` 提供，展示态定义在 `src/shared/chatgpt.ts`。

`project-model-runtime.ts` 按明确的项目根建立 Pi ModelRuntime 和内存凭据，优先恢复本地目录。工作台的模型目录先发布 `local` 快照，随后发起 `automatic`，设置、聊天和用量复用当前项目结果。切换项目时丢弃迟到的旧响应，窗口聚焦和配置变更可重读目录。刷新失败时保留可用配置。ChatGPT 模型列表按项目和账号在进程内记录刷新状态。成功后 30 分钟内复用缓存，连续失败后分别等待 1、5、15、30 分钟，之后保持 30 分钟。只在下一次自动触发时检查时间。后台失败在设置中显示原因，授权失效提示一次并暂停自动发现。重新登录清除该账号状态。手动刷新（`refresh`）可跳过冷却，失败通知显示服务商和原因。

远程 Pi 目录只查已配置密钥的 provider，包含原生缓存、ETag 和合并策略。Pi 目录刷新限时 5 秒，设置 `PI_OFFLINE` 跳过其网络刷新。授权的 ChatGPT 账号目录独立发现。刷新请求按项目、活动账号和授权状态复用，发布前重读本地设置。 `model-resolver.ts` 按请求的 provider/model 查当前项目缓存中的已注册模型，校验地址、项目凭据和思考能力。

## 配置与权威

| 状态 | 所有者与持久化 |
| --- | --- |
| API 密钥、默认地址和 API 模型勾选 | `project/llm-config-store.ts` 持有 `.llm.yaml` 的 `llm` 字段，`desktop/secretStore.ts` 提供凭据访问 |
| 自定义 provider、模型及能力参数 | `project/model-config-store.ts` 按 Pi schema 校验并保存 YAML 的 `providers` 字段 |
| 默认模型、思考等级与辅助模型 | `project/ai-settings-store.ts` 管理 YAML 的 `settings` 字段 |
| ChatGPT 账号及模型勾选 | YAML 的 `chatgpt` 保存账号、授权和 `selectedModels`，账号操作与模型选择分别更新各自拥有的字段 |
| Pi 模型定义输入 | 宿主按 YAML 的 `providers` 生成 `pi/models-runtime.json`，供 Pi 按路径加载 |
| Pi 供应商模型目录缓存 | Pi ModelRuntime 管理 `pi/models-store.json` |
| ChatGPT 安装标识 | 主进程保存在本机 Electron userData 的 `chatgpt-host.json` |

`.llm.yaml` 是模型和账号设置的唯一持久化入口。每次修改读取最新 YAML 并原子替换。旧的 `models.json`、`settings.json` 和 `model-selection.json` 已退出读写路径，升级时原文件留在磁盘。模型运行时加载或刷新前从 YAML 恢复其 JSON 输入。API 供应商条目使用 `provider`、`API_KEY`、`url` 和 `models`。ChatGPT 账号数据包括账号注册、活动账号、OAuth 令牌及模型缓存。凭据按用户选择明文写入项目，诊断脱敏。API 密钥输入可引用环境变量，保存时解析其值。模型级 URL 优先于项目供应商默认地址，模型配置通过 Pi schema 和宿主凭据及地址约束校验。

## AI 设置界面

渲染进程的 `useProjectAISettings` 仅通过 `settings:patchAISettings` 提交已修改的顶层字段。主进程校验并合入最新项目配置。列表和映射按字段整体替换，未提交的字段保持不变。写入失败时，界面从项目重新读取受影响字段，保留其后发生的编辑。聊天与设置页都从 AI 设置读取模型勾选状态。目录只提供模型能力、可用性和供应商信息。修改勾选无需重载目录。目录组件统一监听窗口聚焦、凭据变更和模型刷新事件，同时通知设置 Hook 更新模型选择。主进程在每次遍历供应商时复用该阶段的配置快照，网络刷新完成后重新读取项目配置。

`AISection.tsx` 通过「模型服务」「辅助模型」「自主记忆」三个页签组织项目设置。模型服务列出已配置的服务商和已经创建的自定义服务商，显示凭据状态及已启用的模型数。「添加服务商」按订阅服务和内置 API 服务展示尚未配置的候选，并提供创建自定义服务商的入口。

宽窗口在左侧保留服务商列表，右侧显示当前服务商。空间不足时在同一区域切换列表与详情，通过「服务商列表」返回并恢复焦点。已配置服务商优先打开「模型」页签。未配置服务商优先打开「连接」或「账号」，在这里管理 API 密钥或 ChatGPT 登录。离开连接页签会卸载 API 密钥表单及已读取的明文值。删除自定义服务商从连接页发起，需确认。 [Windows 列表与详情布局](https://learn.microsoft.com/en-us/windows/apps/develop/ui/controls/list-details)

「模型」页签提供搜索、勾选和自定义模型管理。`ProviderModelsPanel.tsx` 在同一内容区切换模型列表与 `ModelConfigurationForm.tsx`。配置表单的「模型连接」和「容量限制」随可用宽度并排或堆叠，「思考档位」在表单内展开。保存或取消后回到列表，并保留搜索条件。

## 自定义模型参数

模型表单读写 YAML 的 `providers.<provider>.models` 条目。表单回填模型自己的显式值。请求地址和 API 类型可以继承服务商配置。上下文窗口 `contextWindow` 和最大输出 `maxTokens` 以 token 为单位，输入正整数。清空后保存会移除对应字段。未知自定义模型省略这两项时，Pi 分别使用 `128000` 和 `16384`。模型目录将解析后的窗口值提供给聊天占用显示，Pi 会话使用同一个窗口值安排自动压缩。实际请求的输出上限还受当次剩余上下文限制。

自定义模型通过每档的「可用」开关选择思考档位。开关默认关闭。`thinkingLevelMap` 的字符串条目表示已开启的档位，空字符串沿用档位标识，缺省和 `null` 表示关闭。关闭某档并保存时会移除该档的条目。加载 Pi 时，项目按启用的档位生成 `reasoning`，并为其他档位补上 `null`。投影仅写入运行时文件。 [Pi 1.3.0 自定义模型](https://github.com/earendil-works/pi/blob/v1.3.0/packages/coding-agent/docs/models.md)

聊天只在模型有可用档位时显示思考菜单。菜单与主进程校验共用同一组档位，之前保存的选择失效时回到「自动」。实际请求字段和值由各 API 的 Pi 适配器生成。表单保存时保留其他已配置的模型属性。

## 辅助模型

后台记忆使用独立的项目级短期缓存键。Pi 根据传输协议发送缓存参数，内容前缀是否匹配和实际命中由服务端决定。主会话使用自己的会话键，两者的系统指令、工具和历史不同。使用相同模型也不代表两者之间能共享整段上下文。

「AI 设置」中的辅助模型面板与聊天共用 `modelProviders.tsx` 的可选模型规则。服务商须已授权，模型须已勾选。作者可添加、移除和上下排序，改动即时保存到 YAML 的 `settings.auxiliaryModels`。每项包含服务商 ID `provider`、模型 ID `model` 和可选的思考强度 `effort`。同一列表中每个服务商和模型组合最多出现一次，初始列表为空。已保存的模型失去授权、取消勾选或移出目录时保留原位置，面板标为「不可选」。恢复可用后可继续使用原条目。

项目的 `settings.auxiliaryTasks` 分别保存标题（`title`）、自主记忆（`memory`）与子任务（`subagent`）的独立开关 `independent` 和候选列表 `models`。首次独立时复制通用顺序与档位，切回通用保留独立列表。独立列表为空或耗尽后直接回退主模型。辅助候选不继承主聊天档位，缺省、自动或失效的档位按自动处理。标题自动模式沿用低开销策略，显式选择的有效档位优先，标题时限和输出预算保持不变。

`auxiliary-model-router.ts` 为标题、子任务和后台记忆按项目读取候选，沿列表顺序解析并调用。取消勾选或无法解析的模型跳过。遇到临时限流、网络错误、超时和服务端错误时，每个候选退避后重试一次，其他失败直接切换。候选用尽或列表为空时，子任务使用主模型的重试预算，标题在原有总时限内只尝试主模型一次。路由集中管理重试，辅助请求关闭 Pi 和供应商 SDK 的附加重试。调用方可传取消信号，并通过 `run` 提供单次模型调用和任务特定的结果校验。[后台记忆](memory-design.md) 使用同一接口，按项目读取 `settings.backgroundMemory` 布尔开关，缺省关闭。 [LiteLLM 的重试与回退](https://docs.litellm.ai/docs/router/learn/reliability)

## 模型请求退避

`model-retry.ts` 为主会话和辅助路由提供同一份退避配置。主会话由 Pi 负责判断可重试错误、取消和历史投影。子任务只重试当前模型请求，沿用已完成的工具结果。主会话和子任务回退到主模型后各自最多重试三次。每次创建 Pi 会话或执行辅助请求时随机选择 750～1250 毫秒的初始间隔，后续间隔逐次翻倍。传输层额外重试关闭。

支持自定义 fetch 的 HTTP 适配器按项目和服务商共享进程内冷却。429 和 503 的 Retry-After 支持秒数和 HTTP 日期。429 未给出有效时间时冷却一秒。发请求前只补足剩余等待，冷却结束时随机错开最多 249 毫秒。剩余冷却超过 30 秒时拒绝本次发送，保留服务端期限。Pi 的 Google 适配器不支持自定义 fetch，仍使用上层指数退避。

## ChatGPT 账号与请求

「ChatGPT 套餐」属于订阅服务。授权前可从「添加服务商」进入账号设置，授权后从「模型服务」打开。

`chatgpt-auth.ts` 实现系统浏览器登录、本机回环回调、PKCE、state、OIDC nonce 和身份校验，持有项目内的注册、刷新、撤销与账号切换。模型调用绑定创建 runtime 时的账号，退出会取消该账号在途请求。向界面返回账号状态，令牌仅由主进程取用。只读子会话使用同一套主进程模型授权。

`chatgpt-provider.ts` 以独立 provider 使用官方 Responses 路线，流式调用携带完整 input，禁用服务端存储，保留可续聊的加密推理。套餐计费依据账号侧信息，项目用量记录 token。 [OpenAI 账号连接规范](https://developers.openai.com/siwc/token-sharing-open-source)

工具往返会再次携带用户图片。ChatGPT 传输层对 Base64 超过 150 万字节的静态 RGB PNG 尝试用 Pi 重编码，允许有损 JPEG。仅在宽高不变且体积减小时使用副本，同一图片对象复用结果。含透明度、动画或调色板的 PNG 跳过优化。项目附件与 Pi 历史不受传输优化影响。

`chatgpt-reasoning.ts` 为所有套餐模型提供低、中、高、超高、最高五档。账号目录如果返回 `supported_reasoning_levels`，刷新时保存声明，运行时仅开放其中 Qings 能发送的档位。声明 `none` 时开放「关闭」。聊天菜单和主进程校验共用运行时映射。所有模型都可选「自动」，请求交由服务端决定强度。已保存的套餐档位失效时使用「自动」，显式请求不支持的档位会报错。模型列表刷新时按账号保存有效的 `context_window` 正整数。聊天占用显示和自动压缩优先使用该默认窗口，缺失或无效时查询 Pi 的同名 OpenAI 模型。两者均无数据时界面显示未知，运行时使用 16,384 token 预算。`max_context_window` 仅表示可配置上限。 [OpenAI 模型规格](https://developers.openai.com/api/docs/models)

## 用量

`src/main/project/token-usage-store.ts` 按请求 ID 去重并维护 `pi-token-usage.jsonl`，用于项目内跨会话统计。设置与聊天累计用量以实际模型响应或工具报告为依据。聊天窗口占用与最近一次输入的分支规则见 [会话运行细节](ai-runtime.md)。

聊天累计用量覆盖整个会话日志和当前在途请求已报告的用量。累计 token 包括未缓存输入、缓存读取、缓存写入和输出。会话缓存命中率用累计缓存读取除以累计输入，其中输入包含前三项。平均输出速度按最近一次主模型响应的完整请求耗时计算，有有效测量时显示。

项目账本按实际调用的 Provider ID 和模型 ID 记录用量。每个对话请求按模型汇总并写入账本，标题和后台记忆按模型尝试记录，记忆使用独立的 `memory` 来源，不计入前台对话累计。失败尝试返回的实际用量也参与统计。设置页按模型标识汇总明细，标签优先使用目录中的服务商名称，目录缺少该服务商时显示已记录的 ID。缺少 Provider ID 的历史记录仅在当前目录中模型 ID 唯一对应一个服务商时并入对应明细，其余显示「未知服务商」。

### 提示词与工具计数

`models/prompt-token-counter.ts` 在主会话的传输适配完成后读取系统提示词及工具声明。以同一模型的一条固定占位用户消息作基准，分别计数基准、带系统提示词的请求以及带系统提示词和工具的请求。相邻计数之差用于展示两个分项。系统提示词包括随请求发送的项目记忆和 Skills 目录，后来读取的 Skill 正文随对话进入上下文。

计数请求沿用生成模型的端点和项目凭据。OpenAI Responses 使用 `responses/input_tokens`。自定义 Chat Completions 端点优先使用 `chat/completions/input_tokens`，缺少这一接口时依次尝试 Responses 计数及 llama.cpp 的 `apply-template`、`tokenize`。Anthropic 使用 `messages/count_tokens`，Gemini 使用 `models/{model}:countTokens`。请求只携带所需的系统内容、工具和固定占位消息，拒绝重定向。相同端点、认证和计数请求复用内存结果。计数与生成并行，超时、端点不支持或 ChatGPT 套餐连接时，分项按 UTF-8 字节数估算并标记 `≈`。 [OpenAI 计数](https://developers.openai.com/api/docs/guides/token-counting) · [llama.cpp 计数路由](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/server.cpp) · [Anthropic 计数](https://platform.claude.com/docs/en/api/messages/count_tokens) · [Gemini 计数](https://ai.google.dev/api/tokens)

## 验证

按改动选择 [模型设置与用量检查](scripts-guide.md#按改动选择验证)。

Pi ModelRuntime 和上下文估算器以锁定依赖为准。升级时核对 `model-config-store.ts` 和 `pi-context-usage.ts` 使用的内部 SDK 接口。账户测试使用本地回调和模拟远端协议。
