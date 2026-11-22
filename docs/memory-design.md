# 项目长期记忆

长期记忆由作者、工作台和当前项目的主会话协作维护。常驻简报 `/memory/memory.md` 保存偏好、工作接续和高价值线索，其他主题用 Markdown 保存并按需读取。正文和草图分别提供作品原文和设计依据。记忆中的链接是普通文本，主题改名或删除后须由作者或主会话根据需要更新链接。

## 资源与公开操作

`src/main/project/memory-service.ts` 使用 `/memory` 挂载，实际文件在项目的 `.Qings/vfs/memory/`。目录声明与容量遵守 [VFS 设计](vfs-module-design.md)。主题列表从目录声明递归派生，单文件编辑以完整原文的 digest 做版本校验，正文修改保留原属性头。

| 入口 | 责任 |
| --- | --- |
| `listMemoryDocuments(root)` | 返回按声明顺序遍历的主题路径和名称 |
| `readCreativeMemory(root, address?)` | 返回指定主题的正文、digest 和格式诊断，默认读取常驻简报 |
| `saveCreativeMemory(root, address, content, digest)` | 校验版本后保存正文，提交成功可返回内容变更 |
| `editMemory(root, edits)` | 在一次事务中处理 1 至 100 项结构或内容编辑，每项以地址和基线 digest 定位 |
| `readMemoryForPrompt(root, signal?)` | 为当前轮次读取常驻简报的完整原文，缺少声明时恢复声明并返回变更记录 |

`editMemory` 中 `digest: null` 表示创建主题，附 `destination` 表示移动，现有主题的 `content: null` 且无目标地址表示删除。同一次计划里的操作和容量校验通过后才提交。UI 经可信 `project:*` 记忆处理器读写，`creative-rules` 功能通过共享文档会话处理保存和恢复稿。

## 会话装配和权限

`src/main/llm/conversation/conversation-turn.ts` 在首次组装会话提示词时调用 `readMemoryForPrompt`，将原文交给提示组装器。缺少常驻简报声明时，事务在同一位置重新建立声明，可读取保留的实际内容或为缺失文件创建空文档。会话继续使用初始简报快照，需要确认后来更新的约定时可读取当前简报。包含记忆权限的 `search` 可直接查询常驻简报及主题正文。

当前内置子任务角色按 Markdown 的 `access` 声明由宿主绑定权限，当前四个角色的记忆访问均为 `none`。主会话根据作者明确的跨会话记忆请求管理主题和索引的保存、更新或删除，并决定何时把资料交给子任务作上下文。工具权限、角色发现与执行见 [Agent 架构](agent-architecture.md)。

`verify:vfs` 覆盖资源编辑、固定入口重建、搜索和容量。`verify:vfs-ui` 检查长期记忆工作区。`verify:memory-evaluation` 通过隔离的提示和 Skill 快照验证评测链路，`verify:pi-subagents` 用确定性的 CLI 场景核验权限和隔离。
