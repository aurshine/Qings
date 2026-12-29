# Agent、Skills 与子任务

## 分层职责

| 组成 | 当前权限与职责 |
| --- | --- |
| `prompts/main-agent.md` | 声明主会话的创作职责、作品资源、工具约定和动态内容的占位符 |
| `prompts/chat-title.md` | 标题生成模板。由 `model-requests.ts` 将转义的输入填入单条用户消息并限定输入、输出和期限 |
| `src/main/llm/prompt-composer.ts` | 填入会话初始项目名，保留 Skill 与记忆的轮次占位符，并转义项目数据 |
| `src/main/llm/runtime/pi-agent-runtime.ts` | 在主会话模型请求中按模板位置展开 Skill 目录与本轮记忆简报 |
| `resources/ai/runtime.yaml`、`resources/ai/tools.yaml` | 工具目录的定位、名称、启用状态、分类和分区范围 |
| `resources/ai/tool-descriptions/`、`src/main/llm/tools/` | 调用说明、参数 schema、执行授权、结果投影与提交 |
| `resources/ai/skills/` | 内置任务方法、按需加载的资料与模型输入格式 |
| `src/main/llm/subagents/` | 执行一次性只读子会话，记录报告、步骤和实际模型用量 |
| `src/main/project/memory-service.ts` | 记忆批量编辑与完整简报读取。每个用户轮次从 `/memory/memory.md` 获取当前简报 |

主会话负责作者讨论、创作、项目资源保存和审阅。提示指导设计确认、取证和信息边界。宿主的目录、格式、容量和写入权限由资源与运行时执行。 [工具设计](tool-output-design.md)

主提示以幕后企划为理解作者与作品的主要入口，从已有正文判断叙述习惯、故事节奏和情感尺度，区分幕后真相、人物所知、叙述视角与读者已知的信息。辨认创作意图、寻找可比原文、追踪人物与关系、推演读者体验、回读修整这五项方法常驻主提示，由主会话按任务需要选用，无需加载 Skill 或单独交付分析过程。

专项任务依据当前交付选择 Skill。主会话按需使用创作经验，按作者明确要求编辑记忆。可选的后台观察器单独提取轻小说创作偏好。 [项目长期记忆](memory-design.md)

主模板以 `{currentProjectName}`、`{skillCatalog}` 和 `{memory}` 声明动态内容的位置。项目名在创建快照时填入。Pi 的 `before_agent_start` 扩展在请求前填入 Skill 目录和本轮记忆。主会话请求使用替换后的模板正文，工具名称、说明和参数作为工具声明发送。Pi 日志保留结构化段落，用于重放和分类估算。

## Skill 生命周期

首次初始化项目 VFS 时提交应用模板，项目当前版本以 `/skill` 的已声明资源为准。在 Skills 页点击刷新并确认后，应用通过 `src/main/project/skill-service.ts` 更新项目中的同名内置 Skill 并补齐缺项。定义位于 `/skill/<name>/SKILL.md`，目录名与定义的 `name` 一致，`description` 和正文需要有效内容。`src/main/project/project-vfs.ts` 管理定义和候选校验，容量来自 `src/shared/resource-limits.ts`。当前单 Skill 文件上限为 5 MB，整个 Skill 分区为 25 MB。

`src/main/llm/registry/skill-registry.ts` 根据当前项目已声明的有效定义构建原生 Skill 目录。主会话在首次准备系统提示词时确定自动发现目录，后续轮次沿用该快照。开关保存为定义顶层的布尔字段 `disable-model-invocation`，为 true 时从新会话的自动发现目录隐藏。用户可用 `/skill:<name>` 显式展开有效定义，包括自动目录中隐藏的项目 Skill。展开读取当前 VFS 内容，失效定义有明确诊断，原任务文字仍随请求传递。同一 Skill 的相对资料链接从定义所在的虚拟目录解析。跨 Skill 引用与工具调用使用绝对虚拟路径。工具继承当前轮次授权。

内置入口包括 `custom-skill-creator`、`fiction-style-analysis`、`media-design` 和 `media-translator`。Skill 提供方法与参考资料，授权以宿主为准。 [视听设计与转译](media-production-design.md)

[小说写作风格分析](../resources/ai/skills/fiction-style-analysis/SKILL.md) 从已读正文提取文风、写作习惯、叙事方式与故事风格，以跨场景证据、反例和适用范围解释审美机制。默认在对话中交付完整分析，作者明确要求时可将精炼结论保存到记忆。内置定义默认关闭自动调用，可用 `/skill:fiction-style-analysis` 显式调用，或在 Skill 管理中开启后于新会话自动选用。

工作台的 `SkillWorkspace` 默认展示用途与渲染后的 `SKILL.md`。用途在页头菜单左侧的可用空间内换行，阅读区与文件栏等宽。有附带资料时可以按相对路径切换文件。进入编辑后，定义的用途和正文共用一个恢复草稿及版本校验。页头菜单可添加资料或删除整个 Skill。添加时输入 Markdown 文件名，文件创建在该 Skill 的 `references/` 目录。删除单份资料从对应文件栏进入，删除前确认范围。

## 子任务协作

`subagent` 接收 `{ task }`。主会话决定何时委派，在 `task` 写明目标、范围、必要摘录、已知资料的完整虚拟路径或搜索范围，以及交付要求。剧情核对可要求附上原文行段、短引文和判断性质。主会话核实关键依据并负责整合、保存和交付。

`tools/subagent.ts` 从主会话已启用的工具中选取分类为只读的工具，并按继承的项目授权绑定。目前包括正文、企划和 Skill 的 `read` 与 `search`。项目记忆由主会话管理。子会话仅以任务文本启动新的 Pi Agent 实例，系统提示为空。每次调用独立运行，过程和报告随主会话的工具回执保存。

`subagent-runtime.ts` 按项目辅助模型顺序请求，切换模型时继续使用同一子任务中已有的工具结果。主会话以实际模型标识记录用量，失败回执附带已有阶段报告。 [模型路由与用量](model-design.md)

## 验证与参考

`verify:system-messages` 核对装配与转义，`verify:pi-conversation` 核对模型收到的段落顺序、会话快照复用、逐轮记忆刷新和工具声明，`npm run export:system-prompt` 可离线导出实际请求。`verify:tool-descriptions` 验证工具目录和 schema，`verify:skills`、`verify:pi-skills` 验证定义、链接、发现和展开。`verify:pi-subagents` 用本地回环服务检查子任务请求、只读范围、模型回退、报告重开和停止。

`npm run evaluate:skill-routing` 复用本机回环评测链路，在合成项目中记录实际工具调用、回答及资源 Diff。用例覆盖视听设计、锁定方案转译、局部修订、缺失参考、选区润色、小说风格分析与 Skill 编写。评审分别检查 Skill 选用和产物，支持用改动前快照对照。 [用例与评分方式](../scripts/fixtures/skill-routing/rubric.md)
