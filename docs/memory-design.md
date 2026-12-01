# 项目长期记忆

长期记忆由作者、工作台和当前项目的主会话协作维护。常驻简报 `/memory/memory.md` 保存偏好、工作接续和高价值线索，其他主题用 Markdown 保存并按需读取。正文和企划分别提供作品原文和设计依据。记忆中的链接是普通文本，主题改名或删除后须由作者或主会话根据需要更新链接。

## 资源与公开操作

`src/main/project/memory-service.ts` 使用 `/memory` 挂载，实际文件在项目的 `.Qings/vfs/memory/`。目录声明与容量遵守 [VFS 设计](vfs-module-design.md)。主题列表从目录声明递归派生，单文件编辑以完整原文的 digest 做版本校验，正文修改保留原属性头。

| 入口 | 责任 |
| --- | --- |
| `listMemoryDocuments(root)` | 返回按声明顺序遍历的主题路径和名称 |
| `readCreativeMemory(root, address?)` | 返回指定主题的正文、digest 和格式诊断，默认读取常驻简报 |
| `saveCreativeMemory(root, address, content, digest)` | 校验版本后保存正文，提交成功可返回内容变更 |
| `editMemory(root, edits)` | 在一次事务中处理 1 至 100 项结构或内容编辑，每项以地址和基线 digest 定位 |
| `readMemoryForPrompt(root, signal?)` | 为当前轮次读取常驻简报的完整原文，缺少声明时恢复声明并返回变更记录 |

`editMemory` 中 `digest: null` 表示创建主题，附 `destination` 表示移动，现有主题的 `content: null` 且无目标地址表示删除。同一次计划里的操作和容量校验通过后才提交。记忆页面复用工作台文件栏、目录正文编辑器和文档会话。结构操作经过文件树服务，保存与恢复稿经过文档服务。

## 会话装配和权限

`src/main/llm/conversation/conversation-turn.ts` 在每个用户轮次开始时调用 `readMemoryForPrompt`，从项目 VFS 读取当前已提交的简报。缺少常驻简报声明时，通过事务重新建立声明，并读取保留的内容或空文档。非空原文经转义后以 `<project_memory>` 块填入 `{memory}`，在轮内保持固定，下一轮刷新。旧快照的冻结记忆块在发送前剥离。使用无 `{memory}` 占位符的旧快照时，可通过已授权的 `read` 或 `search` 获取当前简报。Agent 直接使用足够的简报，需要专题、核对本轮写入或解决资料冲突时再读取文件。

主提示要求主会话主动保存稳定的文风偏好、协作约定、已确立的接续点、资料索引及有依据的文风发现。写入前检查并合并同主题条目，及时更新已核实过时的内容及索引。成功变更后在当轮告知作者。只读或不保存要求优先，正文与幕后写入仍由作者明确指定。记忆可索引剧情资料并记录工作状态，源事实继续由作品资源提供。

内置子任务按 Markdown 的 `access` 声明由宿主绑定权限，当前四个角色的记忆访问均为 `none`。主会话按任务决定是否把所需资料交给子任务作为上下文。工具权限、角色发现与执行见 [Agent 架构](agent-architecture.md)。

`verify:vfs` 覆盖资源编辑、固定入口重建、搜索和容量。`verify:vfs-ui` 检查长期记忆工作区。`verify:pi-conversation` 验证同一会话刷新、同一轮写入后快照稳定，以及旧会话、分支与空简报。`verify:memory-evaluation` 通过隔离的提示和 Skill 快照验证评测链路，`verify:pi-subagents` 用确定性的 CLI 场景核验权限和隔离。
