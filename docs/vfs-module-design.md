# 项目虚拟资源文件系统

VFS 管理项目内已声明的 Markdown 资源。`.directory.md` 的 `children` 决定成员、种类和顺序。已声明资源的原文取自磁盘。文稿、幕后企划、Skill、记忆及模型工具使用同一份声明和原文。

## 挂载与格式

应用直接在项目根保存配置、会话、恢复记录等应用状态。项目资源统一存放在同级的 `vfs/`，四个虚拟分区与同名的磁盘子目录一一对应。项目打开只读取当前布局。

| 虚拟地址 | 项目内挂载位置 | 领域约束 |
| --- | --- | --- |
| `/` | `vfs/` | `.directory.md` 固定声明下列四个分区 |
| `/fiction` | `vfs/fiction/` | 文稿和目录 |
| `/backstage` | `vfs/backstage/` | 企划文件与可写目录可以按任意层级组织 |
| `/skill` | `vfs/skill/` | 项目 Skill 定义及参考 Markdown |
| `/memory` | `vfs/memory/` | 常驻简报和按需查询的资料，可用目录组织 |

每个目录的资源原文存为 `.directory.md`，可在 YAML 属性头后写 Markdown 正文。没有属性时可直接写正文。省略 `children` 表示空目录，虚拟根仍须声明四个固定分区。文件子项以小写 `.md` 结尾。以下示例将 `第一章.md` 放在当前目录的首位，并附上卷简介。

~~~markdown
---
children:
  - name: "第一章.md"
    kind: "file"
---

本卷讲述主角初到山城的经历。
~~~

`vfs/storage.ts` 按固定分区和完整路径段定位实际文件。读取校验项目路径包含关系、名称规范、链接、文件身份与大小，按严格 UTF-8 解码。`exist` 沿声明树定位成员。`snapshot` 可为已声明但缺少实体的资源补建空文件，`peek` 可读出同样的空内容且跳过补建。项目已打开时若根目录声明缺失，读取会报错并保留磁盘状态。宿主按分区校验名称、属性和容量，字节上限集中定义在 `src/shared/resource-limits.ts`。

`vfs/resource.ts` 负责分离原文、YAML 属性头和正文。有效属性头须以两条独立的 `---` 行包围 YAML 映射，属性支持可序列化值。解析失败的文件仍可带诊断读取，字段编辑要求合法属性头。正文保存保留原属性头，正文开头本身会形成属性头时加空属性头保持原正文。属性编辑保留正文及可保留的注释，按原换行风格序列化。原文读取保留 BOM、LF、CRLF 或 CR。文件分页按正文行计数，返回头部及选中行原文。

## 模块和调用入口

| 模块 | 入口和职责 |
| --- | --- |
| `src/main/project/vfs/index.ts` | `Vfs` 和 `ResourceTransaction`。按项目串行读取及提交，同一操作复用已读取的原文和目录声明 |
| `src/main/project/vfs/storage.ts` | 虚拟路径与固定分区映射，实际文件的范围判断、读取与校验 |
| `src/main/project/vfs/resource.ts` | 资源原文解析、属性修改、正文替换与原始行切分 |
| `src/main/project/project-vfs.ts` | `getProjectVfs` 装配项目资源队列。`changeResources` 应用业务校验、挂接 AI 捕获与持久提交，返回 `{ value, changed }` |
| `src/main/project/project-lifecycle.ts` | 恢复提交后挂载资源，释放时取消搜索与统计，排空提交并关闭 VFS |
| `src/main/project/file-tree-service.ts` | 树查询、创建、排序、改名、移动、复制、删除和安全定位。树节点以虚拟路径标识，排序提交父目录路径和有序成员名，由 VFS 校验完整性和唯一性 |
| `src/main/project/manuscript-service.ts` | 正文快照、按原文摘要读取及保存、字面量搜索、另存 |
| `src/main/project/memory-service.ts`、`src/main/project/skill-service.ts` | 领域数据投影、操作与约束 |

`Vfs.read(path, offset?, limit?)` 返回 `{ path, kind, text, pagination, diagnostics }`。文件从第 1 行开始，默认每页 2000 行，负 `limit` 读取剩余行。目录返回原始目录描述和 `pagination: null`。需要遍历或操作多个资源时，`query` 提供 `exist`、`snapshot`、`peek`、`walk`，`transaction` 提供候选视图上的读取和变更。资源表示使用 `Snapshot`，业务模块按需投影到各自 DTO。`Vfs.listDirectory(path)` 按声明顺序列出直接子项，缺失路径或文件路径返回空列表。聊天补全经可信 `fs:listResourceDirectory` 获取名称、种类和虚拟路径，列表读取无需加载文件正文或创建缺失资源。

业务修改统一经 `changeResources` 提交。事务内的 `declare` 通过父目录插入成员，位置使用从 0 开始的索引。`order` 接受完整直接成员序列。删除撤销父目录声明，实际文件可由缓存清理回收。复制要求同分区且源目标不重叠，目标需可声明。移动在同一事务中复制到目标并撤销源声明。同目录改名保留原目录位置，跨目录移动默认追加到目标目录末尾。重新声明可重新访问尚未清理的磁盘内容，复制会根据目标实际文件的基线建立或替换文件。

文件树拖放到条目前后时，插入线的缩进对应目标层级。拖到目录行中央会追加到该目录，拖到树底部空白区会排在分区根目录末尾。跨目录指定位置时，`moveFile` 通过可选的 `destinationOrder` 传入移动后目标目录的完整成员名序列。`moveTreeEntry` 在同一事务中执行移动和排序。若清单与目标成员不符，整次移动失败，源目录和目标目录均保留原状。

## 清理未声明资源

设置中的「清理缓存数据」经 `project:clearCacheData` 清理当前授权作品。`Vfs.clearUndeclaredResources` 与资源读写共用项目队列。从 `vfs/` 根目录沿 `.directory.md` 的 `children` 检查真实目录，整棵未声明的目录作为一项删除。已声明的目录和文件、目录声明本身，以及 `vfs/` 外的资源都受保护。扫描跳过直接遇到的符号链接和目录联接。删除未声明目录时，目录内的链接随目录移除，链接目标受保护。

无效的声明、非空目录缺少声明、已声明路径与磁盘名称或类型不一致，以及复查时发现的声明变化，都会在删除前停止清理。确认后清理历史 Diff、无用快照和未声明资源，并回传各项清理数量。删除中途遇到 I/O 错误时，已完成的删除生效，可再次清理其余项目。

## 提交、初始化和通知

首次初始化从 `resources/ai/vfs/.directory.md` 和同一应用的 Skill 模板一次提交项目资源声明。后续项目打开使用已有声明。Skills 页的刷新操作经确认后先处理待保存的编辑，再调用 `refreshBundledSkills`。提交成功后发布 Skill 结构变更事件，页面据此重读列表和当前文件。Skill 调用开关通过 `disable-model-invocation` 属性保存，Definition 读取与模型发现通过项目池取得当前内容。

事务在队列内从磁盘读取基线，处理候选并执行容量与格式校验，再由宿主核对磁盘前后值并提交。基线和候选随事务结束释放，下一次操作重新读盘。对话工具可向 `changeResources` 传入 `onFilesCommitted`，在提交成功后接收变动文件的虚拟路径与原文首尾值。`drain` 等待项目队列，`close` 阻止新增任务并排空队列。提交异常和轮次文件对比见 [提交与审阅](resource-changes-design.md)。

UI 经 preload 和可信 IPC 调用领域服务。写入服务可返回 `ResourceMutation<T>`，成功提交后 IPC 为 `change` 补上授权的 `ProjectRef` 和递增 `revision`。文稿另存与资源定位通过宿主提供选择文件和打开资源管理器的回调。Agent 通过宿主业务工具进入同一项目池，工具授权、参数及模型输出各自由工具层负责。

`verify:vfs` 覆盖固定分区、外部原文与目录声明变化、结构变更、容量、提交恢复及轮次文件对比。`verify:project-identity` 覆盖授权、按摘要读取、事件和另存。`verify:vfs-ui` 覆盖真实界面读写。进程依赖见 [项目结构](project-structure.md)。
