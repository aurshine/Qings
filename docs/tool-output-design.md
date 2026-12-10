# 工具执行、回执与停止

## 入口与权限

`src/main/llm/registry/tool-registry.ts` 用 `resources/ai/tools.yaml` 选择并绑定已实现的资源工具。`createProjectTools` 以项目、资源权限、搜索范围和通知回调作为执行上下文。 `tools/common/tool-preflight.ts` 检查参数和取消状态，`tools/common/vfs-access.ts` 检查虚拟地址及授权，写入在项目 VFS 事务内完成。资源写入必须有通知回调。已提交的变更在通知失败时仍以持久数据为准。

`/fiction`、`/backstage`、`/skill` 和 `/memory` 分别对应 `workspace`、`plot`、`skills` 和 `memory` 权限。读取根目录时按授权范围过滤成员，写入根目录需要四区写权限。限制文稿子树时，读取和搜索按完整路径段校验边界。

| 工具 | 当前执行契约 |
| --- | --- |
| `read` | `requests` 包含一个或多个虚拟路径。目录提供完整描述，文件按一基正文行分页，默认 2000 行。单资源错误在该项回执中记录 |
| `search` | 按授权路径逐行搜索文件和目录正文，目录递归。返回资源的虚拟地址、命中行及分项错误。[匹配和分页规则](resource-search-design.md#项目搜索接口) |
| `edit` | 在当前原文中精确替换唯一出现的 `old_text`，空 `new_text` 表示删除该文本。记录层也可用它更新父目录的 `children` |
| `write` | 对已声明资源原样追加或覆盖完整 Markdown。目录成员可随描述的 `children` 变化创建、移除或重排 |
| `move` | 按完整的 `from` 和 `to` 在同分区移动，目标父目录须已声明。仅调整同目录顺序时编辑父目录 `children`。Skill 根改名时同事务更新定义名 |
| `subagent` | 接收 `task`，运行一次性只读子会话并等待报告。主会话负责交接材料 |

`read` 和 `search` 将非根路径末尾的单个 `/` 视为目录要求。传入 `/fiction/` 时，成功回执的目标路径为 `/fiction`。目标声明为文件时返回 `INVALID_PATH` 并提示「目标是文件，预期为目录」。路径中的 `//` 仍返回 `INVALID_PATH`。

`read` 与 `search` 的负整数 `limit` 表示读取剩余数据。选区文字和路径是输入证据，写入范围仍受宿主权限及候选约束。业务操作的精确参数以各工具的 schema 为准。 [Agent 装配](agent-architecture.md)

`resources/ai/tool-descriptions/` 说明工具用途、前置条件、副作用与结果如何用于下一步。参数类型、默认值和分页单位由 schema 表达，跨工具的目录声明与保存边界由主提示说明。资源格式问题、未覆盖目标和可用阶段报告由实际回执提供。搜索的 `reached_end` 表示已经到达结果末页，分项错误仍表示覆盖不完整。

## 三种输出

`tools/common/tool-result.ts` 用同一事实派生 `details.receipt`、模型消息和 `details.display`。完整回执包含 `ok`、`tool_name`、`tool_id` 与 `data`，失败 data 为诊断文本。

- 模型文本使用 `qings_read`、`qings_search`、`qings_edit`、`qings_write`、`qings_move` 或 `qings_subagent` 外层。读取返回 `resource` 中的原文和分页，搜索按 `resource` 分组并用 `hit` 的 `line` 表示一基行号。写入返回成功与诊断，子任务使用 `qings_report` 返回完整报告。分项失败携带 `error`，未知工具返回实际可用名单。
- 原生回执保留完整结果与调用关联。`runtime/pi-tool-result-boundary.ts` 对齐完成事件与 `toolResult`，包括进入执行之前的错误。主会话和子会话共用锁定版本的 Pi 事件适配。
- 资源工具卡收起时显示操作、目标和执行状态。主时间线的读取卡显示请求的资源数，子 Agent 时间线的单资源读取也显示资源名和已知行范围。展开后显示本次返回的原文、命中行、差异或移动路径。读取预览每项最多 8,000 字符、每次调用合计最多 48,000 字符。其余原文按页读取当前会话分支中的完整回执。搜索详情显示搜索词、检索范围和返回命中数，命中摘录围绕搜索工作线程记录的首个匹配位置展示。
- 编辑和写入由 VFS 的事务结果确认是否发生变更。确认变化后，界面用该次调用的精确替换参数或追加、覆盖内容展示结果。编辑卡显示删除和新增片段，失败状态单独呈现目标与原因。整轮文件前后状态从[本轮改动](resource-changes-design.md#每轮文件对比)查看。
- 搜索卡标题按路径去重显示返回结果中的命中资源数。同一资源命中多行时只计一次。命中行分多页返回时，标题标明本页命中数。
- 失败卡显示返回给 Agent 的错误正文和回执中的错误码。读取与搜索的分项错误跟随对应资源，成功项仍可查看。缺少完成回执时，卡片标记执行中断。
- 子 Agent 卡收起时只显示「子agent」。展开后显示完整任务、执行状态、模型和按发生顺序排列的执行过程。运行中显示当前请求的 `服务商 ID/模型 ID`，完成后显示交付最终任务报告的模型，包含回退到主对话模型的情况。任务失败时，详情保留失败原因和已发生的步骤。步骤实时更新，并复用普通工具详情。完整任务报告可在时间线末尾展开。子 Agent 运行中可查看读取节选，委派结束后可按页展开剩余原文。
- 实时工具卡从工具完成事件投影，重开会话时工具卡直接从原生日志的 `toolResult` 投影。执行过程和子步骤已读取的原文随父调用结果保存，成功回执还保存交付报告的模型标识。主 Agent 收到报告或错误。按需加载只访问选中分支里的记录。预览上限由 `src/shared/tool-display.ts` 管理。

## 失败与恢复建议

返回给模型的错误包含原因和下一步建议。工具结果适配层区分参数校验失败、参数截断、调用被拦截和执行后失败。解析或校验失败的回执说明调用未执行，参数校验保留出错字段和可用的 schema 说明，省略完整参数回显。资源失败保留底层可确认的虚拟路径，例如移动时指出缺失的是源资源还是目标父目录。

`tools/common/tool-recovery.ts` 按工具和错误原因提供恢复建议。对未能确认写入结果的执行后失败，建议先核对资源状态再考虑重试。执行失败且已确认有资源变更时，回执列出已完成的变更，提示只处理尚未完成的部分。子任务失败仍返回已有阶段报告。

批量读取的模型回执在有失败时显示 `succeeded` 和 `failed` 数量，并用 `argument` 标明对应请求的下标，即使该项路径不可用。读取和搜索的分项失败作为批量结果返回，成功项仍可使用。

## 取消与改动审阅

`runtime/pi-agent-runtime.ts` 在工具进入 execute 时检查轮次信号。已经开始的工具使用独立执行信号，取消主轮次后仍可完成提交、子任务和用量上报。 `conversation/chat-run.ts` 等待真实结果、保存用量并保存本轮文件前后快照，随后发出终态。失败结果保存可证实的变更和脱敏诊断。 [会话运行细节](ai-runtime.md)

`verify:tool-descriptions`、`verify:pi-schemas` 检查公开目录和输入，`verify:vfs` 核验真实资源操作。`verify:tool-result-projections`、`verify:tool-runtime-boundary` 检查模型、回执和日志的入口边界。`verify:tool-lifecycle`、`verify:pi-subagents` 覆盖开始执行后的停止和持久化，以及子任务实时、重开和分支分页。`verify:tool-output-ui` 检查展开、预览和错误原文。

界面按需展开详情的设计参考渐进披露。 [渐进披露](https://www.nngroup.com/articles/progressive-disclosure/)
