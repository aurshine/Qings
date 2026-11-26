# Agent、Skills 与专业子任务

## 分层职责

| 组成 | 当前权限与职责 |
| --- | --- |
| `prompts/main-agent.md` | 主会话身份、创作与执笔决策、证据定位、作者确认、委派时机 |
| `prompts/chat-title.md` | 标题生成模板。由 `model-requests.ts` 将转义的输入填入单条用户消息并限定输入、输出和期限 |
| `src/main/llm/prompt-composer.ts` | 填入会话初始项目名称和记忆简报 |
| `resources/ai/runtime.yaml`、`resources/ai/tools.yaml` | 工具目录的定位、名称、启用状态、分类和分区范围 |
| `resources/ai/tool-descriptions/`、`src/main/llm/tools/` | 调用说明、参数 schema、执行授权、结果投影与提交 |
| `resources/ai/skills/` | 内置任务方法、按需加载的资料与模型输入格式 |
| `resources/ai/subagents/` | 内置独立角色的任务范围、提示和申请的逐区权限 |
| `src/main/project/memory-service.ts` | 完整简报与专题记忆的读写。主会话从 `/memory/memory.md` 获得开场简报 |

主会话负责作者讨论、创作、项目资源保存和审阅。剧情查询员按指定时间范围检索原文及关联企划，报告需标明完整虚拟地址、行段、短引文与判断性质。提示指导设计确认、取证和信息边界。宿主的目录、格式、容量和写入权限由资源与运行时执行。 [工具设计](tool-output-design.md)

主提示按任务决定取证范围。续写、剧情推演和因果审阅按剧情与人物工作流核对正文、企划及角色所知。局部文句处理使用选区和必要上下文，专项任务依据当前交付选择 Skill。长期记忆按需读取，写入、更新和删除由作者明确要求。 [项目长期记忆](memory-design.md)

## Skill 生命周期

首次初始化项目 VFS 时提交应用模板，项目当前版本以 `/skill` 的已声明资源为准。在 Skills 页点击刷新并确认后，应用通过 `src/main/project/skill-service.ts` 更新项目中的同名内置 Skill 并补齐缺项。定义位于 `/skill/<name>/SKILL.md`，目录名与定义的 `name` 一致，`description` 和正文需要有效内容。`src/main/project/project-vfs.ts` 管理定义和候选校验，容量来自 `src/shared/resource-limits.ts`。当前单 Skill 文件上限为 5 MB，整个 Skill 分区为 25 MB。

`src/main/llm/registry/skill-registry.ts` 根据当前项目已声明的有效定义构建原生 Skill 目录。主会话在首次准备系统提示词时确定自动发现目录，后续轮次沿用该快照。开关保存为定义顶层的布尔字段 `disable-model-invocation`，为 true 时从新会话的自动发现目录隐藏。用户可用 `/skill:<name>` 显式展开有效定义，包括自动目录中隐藏的项目 Skill。展开读取当前 VFS 内容，失效定义有明确诊断，原任务文字仍随请求传递。资料路径相对于定义所在虚拟目录，工具继承当前轮次授权。

内置入口包括 `custom-skill-creator`、`fiction-style-analysis`、`media-design` 和 `media-translator`。Skill 提供方法与参考资料，授权以宿主为准。 [视听设计与转译](media-production-design.md)

[小说写作风格分析](../resources/ai/skills/fiction-style-analysis/SKILL.md) 从已读正文提取文风、写作习惯、叙事方式与故事风格，以跨场景证据、反例和适用范围解释审美机制。按请求把经过验证的结论整理成供续写或审稿参考的条件性规则。默认在对话中交付分析，保存由作者明确要求。内置定义默认关闭自动调用，可用 `/skill:fiction-style-analysis` 显式调用，或在 Skill 管理中开启后于新会话自动选用。

工作台的 `SkillWorkspace` 默认展示用途与渲染后的 `SKILL.md`。用途在页头菜单左侧的可用空间内换行，阅读区与文件栏等宽。有附带资料时可以按相对路径切换文件。进入编辑后，定义的用途和正文共用一个恢复草稿及版本校验。页头菜单可添加资料或删除整个 Skill。添加时输入 Markdown 文件名，文件创建在该 Skill 的 `references/` 目录。删除单份资料从对应文件栏进入，删除前确认范围。

## 子任务协作

`src/main/llm/subagents/upstream/agents.ts` 装配内置角色 Markdown。每个文件需包含 `name`、`description`、`tools`、`access` 和系统提示正文。`tools` 可用数组或逗号分隔字符串，空数组为无工具。`access` 明确 `workspace`、`plot`、`skills`、`memory` 的 `none`、`read` 或 `write`。非法定义、重名及未知或停用工具会被拒绝。角色目录为空时省略 `subagent` 工具，合法角色可以通过增删 Markdown 调整。

| 角色 | 交付 |
| --- | --- |
| `story-researcher` | 剧情事实查询与逐项来源，包括人物所知、经历及心理推断 |
| `video-adapter` | 剧情与人物理解、视听改编及台词表达目的 |
| `video-director` | 表演与视听分镜、动作时长和剪辑接点 |
| `video-producer` | 素材职责、版本依赖、生产顺序和交接 |

当前角色使用 `search` 与 `read`，正文、企划、Skill 为只读，记忆权限为 `none`。工具对外接收 `agent` 和 `task`，每次等待一个独立任务。主会话在 `task` 给出问题、范围、版本、原文摘录与虚拟地址，子任务使用这份显式交接。

`tools/subagent.ts` 与 `subagents/upstream/` 分派，`subagents/agent-access.ts` 计算角色申请与父工具和逐分区权限的交集。 `desktop/pi-subagent-process.ts` 用 Electron utilityProcess 启动 Pi CLI，`subagent-runtime.ts` 绑定同项目、同模型的宿主模型和工具桥。凭据留在父进程，子进程只启用批准工具，父会话持有原生记录及用量。

## 验证与参考

`verify:system-messages` 核对装配与转义，`verify:tool-descriptions` 验证工具目录和 schema，`verify:skills`、`verify:pi-skills` 验证定义、链接、发现和展开。`verify:subagent-config`、`verify:pi-subagents`、`verify:subagent-output` 覆盖角色动态发现、工具交集、进程隔离、报告和停止。真实模型的证据质量需要同模型、同材料的行为评测。

`npm run evaluate:skill-routing` 复用本机回环评测链路，在合成项目中记录实际工具调用、回答及资源 Diff。用例覆盖视听设计、锁定方案转译、局部修订、缺失参考、选区润色、小说风格分析与 Skill 编写。评审分别检查 Skill 选用和产物，支持用改动前快照对照。 [用例与评分方式](../scripts/fixtures/skill-routing/rubric.md)

独立角色采用派生的 Pi 分派示例，来源与许可随代码保存。 [派生实现与许可](../src/main/llm/subagents/upstream/)
