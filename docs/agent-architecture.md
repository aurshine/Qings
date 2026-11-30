# Agent、Skills 与专业子任务

## 分层职责

| 组成 | 当前权限与职责 |
| --- | --- |
| `prompts/main-agent.md` | 主会话依次声明身份、任务与交付边界、作品依据、幕后企划、正文写作与审阅、Skill 与记忆、工具约定、初始环境 |
| `prompts/chat-title.md` | 标题生成模板。由 `model-requests.ts` 将转义的输入填入单条用户消息并限定输入、输出和期限 |
| `src/main/llm/prompt-composer.ts` | 填入会话初始项目名，准备 Skill 与工具环境插入点，转义项目数据并识别旧快照中的记忆块 |
| `src/main/llm/runtime/pi-agent-runtime.ts` | 用 Pi 扩展组装 Skill 目录、虚拟工作目录和本轮记忆简报，供实际模型请求使用 |
| `resources/ai/runtime.yaml`、`resources/ai/tools.yaml` | 工具目录的定位、名称、启用状态、分类和分区范围 |
| `resources/ai/tool-descriptions/`、`src/main/llm/tools/` | 调用说明、参数 schema、执行授权、结果投影与提交 |
| `resources/ai/skills/` | 内置任务方法、按需加载的资料与模型输入格式 |
| `resources/ai/subagents/` | 内置独立角色的任务范围、提示和申请的逐区权限 |
| `src/main/project/memory-service.ts` | 完整简报与专题记忆的读写。每个用户轮次从 `/memory/memory.md` 获取当前简报 |

主会话负责作者讨论、创作、项目资源保存和审阅。剧情查询员按指定时间范围检索原文及关联企划，报告需标明完整虚拟地址、行段、短引文与判断性质。提示指导设计确认、取证和信息边界。宿主的目录、格式、容量和写入权限由资源与运行时执行。 [工具设计](tool-output-design.md)

主提示按任务决定取证范围。续写、剧情推演和审阅分别跟踪幕后真相、角色认知、读者认知和叙事视角，非线性叙事同时定位故事时点与阅读位置。局部文句处理使用选区和必要上下文，保留原有动机、事件结果、伏笔及视角。专项任务依据当前交付选择 Skill。主会话主动维护有跨会话价值的项目记忆，遵从本轮只读和不保存要求。 [项目长期记忆](memory-design.md)

主模板的 `{skillCatalog}` 和 `{toolContext}` 分别放在「Skill 与长期记忆」和「工具与交付约定」。Pi 的 `before_agent_start` 扩展在请求文本中就地加入经 Pi 格式化的 Skill 目录与虚拟工作目录 `/`，并将本轮非空记忆简报作为独立段落提供。会话日志继续保存 Pi 的结构化段落，用于重放及分类估算。工具定义和参数继续由 Pi 作为工具声明送给模型。无插入点的会话快照沿用 Pi 默认的 Skill 和工作目录位置。

## Skill 生命周期

首次初始化项目 VFS 时提交应用模板，项目当前版本以 `/skill` 的已声明资源为准。在 Skills 页点击刷新并确认后，应用通过 `src/main/project/skill-service.ts` 更新项目中的同名内置 Skill 并补齐缺项。定义位于 `/skill/<name>/SKILL.md`，目录名与定义的 `name` 一致，`description` 和正文需要有效内容。`src/main/project/project-vfs.ts` 管理定义和候选校验，容量来自 `src/shared/resource-limits.ts`。当前单 Skill 文件上限为 5 MB，整个 Skill 分区为 25 MB。

`src/main/llm/registry/skill-registry.ts` 根据当前项目已声明的有效定义构建原生 Skill 目录。主会话在首次准备系统提示词时确定自动发现目录，后续轮次沿用该快照。开关保存为定义顶层的布尔字段 `disable-model-invocation`，为 true 时从新会话的自动发现目录隐藏。用户可用 `/skill:<name>` 显式展开有效定义，包括自动目录中隐藏的项目 Skill。展开读取当前 VFS 内容，失效定义有明确诊断，原任务文字仍随请求传递。同一 Skill 的相对资料链接从定义所在的虚拟目录解析。跨 Skill 引用与工具调用使用绝对虚拟路径。工具继承当前轮次授权。

内置入口包括 `custom-skill-creator`、`fiction-style-analysis`、`media-design` 和 `media-translator`。Skill 提供方法与参考资料，授权以宿主为准。 [视听设计与转译](media-production-design.md)

[小说写作风格分析](../resources/ai/skills/fiction-style-analysis/SKILL.md) 从已读正文提取文风、写作习惯、叙事方式与故事风格，以跨场景证据、反例和适用范围解释审美机制。默认在对话中交付完整分析，符合条件的精炼结论可按长期记忆约定保存。内置定义默认关闭自动调用，可用 `/skill:fiction-style-analysis` 显式调用，或在 Skill 管理中开启后于新会话自动选用。

工作台的 `SkillWorkspace` 默认展示用途与渲染后的 `SKILL.md`。用途在页头菜单左侧的可用空间内换行，阅读区与文件栏等宽。有附带资料时可以按相对路径切换文件。进入编辑后，定义的用途和正文共用一个恢复草稿及版本校验。页头菜单可添加资料或删除整个 Skill。添加时输入 Markdown 文件名，文件创建在该 Skill 的 `references/` 目录。删除单份资料从对应文件栏进入，删除前确认范围。

## 子任务协作

`src/main/llm/subagents/upstream/agents.ts` 装配内置角色 Markdown。每个文件需包含 `name`、`description`、`tools`、`access` 和系统提示正文。`tools` 可用数组或逗号分隔字符串，空数组为无工具。`access` 明确 `workspace`、`plot`、`skills`、`memory` 的 `none`、`read` 或 `write`。非法定义、重名及未知或停用工具会被拒绝。角色目录为空时省略 `subagent` 工具，合法角色可以通过增删 Markdown 调整。

| 角色 | 交付 |
| --- | --- |
| `story-researcher` | 剧情事实查询与逐项来源，包括人物所知、经历及心理推断 |
| `video-adapter` | 剧情与人物理解、视听改编及台词表达目的 |
| `video-director` | 表演与视听分镜、动作时长和剪辑接点 |
| `video-producer` | 素材职责、版本依赖、生产顺序和交接 |

当前角色使用 `search` 与 `read`，正文、企划、Skill 为只读，记忆权限为 `none`。工具对外接收 `agent` 和 `task`，依次执行独立任务。需要较大范围的取证或有独立产物的专业阶段时，主会话可选择对应角色。已有充分资料的局部编辑和小范围查证由主会话处理。`task` 交接问题、范围、预期产物、版本、阅读截止与必要摘录及虚拟地址。主会话核对报告中的关键依据，整合成果并负责向作者交付。

`tools/subagent.ts` 与 `subagents/upstream/` 分派，`subagents/agent-access.ts` 计算角色申请与父工具和逐分区权限的交集。`desktop/pi-subagent-process.ts` 用 Electron utilityProcess 启动 Pi CLI。`subagent-runtime.ts` 按项目辅助模型顺序选择初始模型，父进程模型桥在同一子任务中续用成功候选。模型请求失败切换时，子进程接收最终尝试的响应，已有工具结果继续参与后续请求。凭据留在父进程，子进程只启用批准工具，父会话用实际模型标识记录用量。全部模型调用失败时，子任务返回失败回执和已有阶段报告。 [模型路由与用量](model-design.md)

## 验证与参考

`verify:system-messages` 核对装配与转义，`verify:pi-conversation` 核对模型收到的段落顺序、会话快照复用、逐轮记忆刷新和工具声明，`npm run export:system-prompt` 可离线导出实际请求。`verify:tool-descriptions` 验证工具目录和 schema，`verify:skills`、`verify:pi-skills` 验证定义、链接、发现和展开。`verify:subagent-config`、`verify:pi-subagents`、`verify:subagent-output` 覆盖角色动态发现、工具交集、进程隔离、报告和停止。真实模型的证据质量需要同模型、同材料的行为评测。

`npm run evaluate:skill-routing` 复用本机回环评测链路，在合成项目中记录实际工具调用、回答及资源 Diff。用例覆盖视听设计、锁定方案转译、局部修订、缺失参考、选区润色、小说风格分析与 Skill 编写。评审分别检查 Skill 选用和产物，支持用改动前快照对照。 [用例与评分方式](../scripts/fixtures/skill-routing/rubric.md)

独立角色采用派生的 Pi 分派示例，来源与许可随代码保存。 [派生实现与许可](../src/main/llm/subagents/upstream/)
