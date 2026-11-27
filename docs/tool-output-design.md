# 工具执行、回执与停止

## 入口与权限

`src/main/llm/registry/tool-registry.ts` 用 `resources/ai/tools.yaml` 选择并绑定已实现的资源工具。`createProjectTools` 以项目、资源权限、搜索范围和通知回调作为执行上下文。 `tools/common/tool-preflight.ts` 检查参数和取消状态，`tools/common/vfs-access.ts` 检查虚拟地址及授权，写入在项目 VFS 事务内完成。资源写入必须有通知回调。已提交的变更在通知失败时仍以持久数据为准。

`/fiction`、`/backstage`、`/skill` 和 `/memory` 分别对应 `workspace`、`plot`、`skills` 和 `memory` 权限。读取根目录时按授权范围过滤成员，写入根目录需要四区写权限。限制文稿子树时，读取和搜索按完整路径段校验边界。

| 工具 | 当前执行契约 |
| --- | --- |
| `read` | `requests` 包含一个或多个虚拟路径。目录提供完整描述，文件按一基正文行分页，默认 2000 行。单资源错误在该项回执中记录 |
| `search` | 按授权路径逐行搜索文件正文，目录递归。跳过目录正文及 YAML 属性头。默认一页 50 条，结果按命中行计数，并附分项错误 |
| `edit` | 在当前原文中精确替换唯一出现的 `old_text`，空 `new_text` 表示删除该文本。记录层也可用它更新父目录的 `children` |
| `write` | 对已声明资源原样追加或覆盖完整 Markdown。目录成员可随描述的 `children` 变化创建、移除或重排 |
| `move` | 按完整的 `from` 和 `to` 在同分区移动，目标父目录须已声明。仅调整同目录顺序时编辑父目录 `children`。Skill 根改名时同事务更新定义名 |
| `subagent` | 会话装配时按实际角色目录加入。以 `agent` 和 `task` 运行单个角色，等待完整报告 |

`read` 与 `search` 的负整数 `limit` 表示读取剩余数据。选区文字和路径是输入证据，写入范围仍受宿主权限及候选约束。业务操作的精确参数以各工具的 schema 为准。 [Agent 装配](agent-architecture.md)

`resources/ai/tool-descriptions/` 说明工具用途、前置条件、副作用与结果如何用于下一步。参数类型、默认值和分页单位由 schema 表达，跨工具的目录声明与保存边界由主提示说明。资源格式问题、未覆盖目标和可用阶段报告由实际回执提供。搜索的 `reached_end` 表示已经到达结果末页，分项错误仍表示覆盖不完整。

## 三种输出

`tools/common/tool-result.ts` 用同一事实派生 `details.receipt`、模型消息和 `details.display`。完整回执包含 `ok`、`tool_name`、`tool_id` 与 `data`，失败 data 为诊断文本。

- 模型文本使用 `qings_read`、`qings_search`、`qings_edit`、`qings_write`、`qings_move` 或 `qings_subagent` 外层。读取返回 `resource` 中的原文和分页，搜索按 `resource` 分组并用 `hit` 的 `line` 表示一基行号。写入返回成功与诊断，子任务使用 `qings_report` 返回完整报告。分项失败携带 `error`，未知工具返回实际可用名单。
- 原生回执保留完整结果与调用关联。 `runtime/pi-tool-result-boundary.ts` 对齐 completion 和原生日志中的 `toolResult`，包括进入执行之前的错误。该适配同时用于主会话和 CLI 子进程，依赖锁定版本的 Pi 事件边界。
- 界面从紧凑展示投影渲染路径、资源变更及简短的分项结果。详细错误原因保存在原生回执中，供诊断使用。读取预览最多 240 字符，资源行展开后可见。资源清单逐批展示，历史与流式界面使用相同展示事实。`src/shared/tool-display.ts` 管理压缩规则，资源行由 `features/chat/ToolResourceDetails.tsx` 展开。

## 取消与改动审阅

`runtime/pi-agent-runtime.ts` 在工具进入 execute 时检查轮次信号。已经开始的工具使用独立执行信号，取消主轮次后仍可完成提交、子任务和用量上报。 `conversation/chat-run.ts` 等待真实结果、保存用量并保存本轮文件前后快照，随后发出终态。失败结果保存可证实的变更和脱敏诊断。 [会话运行细节](ai-runtime.md)

`verify:tool-descriptions`、`verify:pi-schemas` 检查公开目录和输入，`verify:vfs` 核验真实资源操作。`verify:tool-result-projections`、`verify:tool-runtime-boundary` 检查模型、回执和日志的入口边界。`verify:tool-lifecycle`、`verify:pi-subagents` 覆盖开始执行后的停止和持久化，`verify:tool-output-ui` 检查展开、预览和部分失败展示。

界面按需展开详情的设计参考渐进披露。 [渐进披露](https://www.nngroup.com/articles/progressive-disclosure/)
