# 资源提交与对话改动

项目资源原文和目录声明由 [VFS](vfs-module-design.md) 管理。磁盘提交日志负责恢复一次 I/O 操作。对话改动记录保存一轮中已成功提交的文件前后状态。

## 文件提交与恢复

`src/main/project/project-commit.ts` 以规范化项目根串行执行 `commitProjectPlan(root, files)`。计划由文件地址、`before` 和 `after` 组成，读值必须匹配基线。提交层对路径、别名、硬链接和文件类型独立校验。覆盖已有文件采用原子替换，首次发布采用排他的链接操作，保护并发新建的实际文件。Windows 覆盖时先完整写入并刷盘同目录临时文件。普通重命名遇到访问或共享错误时，主进程通过 Koffi 调用 `ReplaceFileW`，指定同目录唯一备份路径。成功后清理备份，已有读者可读完旧文件，新打开的读者读取新版本。调用失败时记录原生错误码；若旧文件已移至备份，尝试排他还原，目标路径已被重新创建时保留备份。

多文件提交先持久化 schema 3 的恢复日志。`.Qings/commits/pending/<operationId>.json` 记录文件摘要与方向，`.Qings/commits/objects/<operationId>/` 保存该操作所需的前后原文。逐项发布前重新核对基线，发布后核对目标状态。失败时先记录 `rollback` 方向，再回退本次计划。回退无法安全完成时保留日志，项目进入待恢复状态。

`initializeProjectCommits` 在激活项目时恢复日志。常规 VFS 访问遇到待恢复日志会提示重新打开项目。域调用根据 `committed`、`unchanged` 或失败状态处理结果，`pending` 表示仍需恢复，磁盘可留有部分写入。VFS 的缓存发布及 UI 的变更通知位于成功提交之后。

## 每轮文件对比

`conversation/chat-run.ts` 以请求 ID 创建独立的改动字典，并把记录回调传给本轮工具。`changeResources` 在事务队列中比较 VFS 基线和候选，提交成功后才调用 `onFilesCommitted`。普通界面写入没有该回调。VFS 编辑钩子继续负责资源校验和诊断，磁盘提交日志继续负责提交恢复。

字典以快照路径为键。第一次改动保存修改前的原文，后续改动只更新最终原文。目录声明的快照路径以 `.directory.md` 结尾，声明带来的资源新增和删除也进入列表。移动表现为源路径删除与目标路径新增。每侧保留完整原文，`null` 表示该侧没有文件，空字符串表示文件存在且为空。

`src/main/project/turn-change-store.ts` 在轮次完成、停止或失败时移除首尾一致的条目，将其余记录原子保存到 `.Qings/turn-changes/<requestId>.json`。零净改动的轮次无记录。应用进程在封存前异常退出时，已经提交的文件仍按 VFS 规则保留，本轮内存快照会丢失。

`src/main/ipc/chat.ts` 在验证 ProjectRef 后提供 `getTurnChangeSummary` 和 `readTurnChangeFile`。聊天中的 `TurnChanges.tsx` 在轮次收尾后读取列表。`TurnDiffViewer.tsx` 在列表和选中项标题使用摘要的 `displayPath`，例如 `/backstage/主题企划`，并通过摘要的 `path` 读取选中快照的两份原文交给 Monaco。设置中的缓存清理可在无活跃轮次时清除历史文件对比，并清理未被恢复稿引用的基线。

`verify:vfs` 和 `verify:atomic-write` 覆盖资源提交、回滚和恢复。`verify:vfs` 还覆盖连续编辑、净改动消除、轮次隔离、目录声明和移动。`verify:tool-lifecycle` 与 `verify:pi-conversation` 验证停止后已提交的改动可审阅。`verify:manuscript-diff-ui` 验证终态刷新、快照延迟传输和左右对比。
