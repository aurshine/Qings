# 项目虚拟资源文件系统

VFS 管理项目内已声明的 Markdown 资源。目录描述的 `children` 决定资源存在性、种类和顺序。文稿、草图、Skill、记忆及模型工具共享这份声明和项目内资源池。

## 挂载与格式

| 虚拟地址 | 项目内挂载位置 | 领域约束 |
| --- | --- | --- |
| `/` | `.Qings/vfs/` | `.directory.md` 固定声明下列四个分区 |
| `/fiction` | 项目根 | 文稿和目录 |
| `/sketch` | `.Qings/vfs/sketch/` | 分区直接包含剧情链目录，链下直接包含草图文件 |
| `/skill` | `.Qings/vfs/skill/` | 项目 Skill 定义及参考 Markdown |
| `/memory` | `.Qings/vfs/memory/` | 常驻简报和按需查询的资料，可用目录组织 |

每个目录的资源原文存为 `.directory.md`，可在 YAML 属性头后写 Markdown 正文。没有属性时可直接写正文。省略 `children` 表示空目录，虚拟根仍须声明四个固定分区。文件子项以小写 `.md` 结尾。以下示例将 `第一章.md` 放在当前目录的首位，并附上卷简介。

~~~markdown
---
children:
  - name: "第一章.md"
    kind: "file"
---

本卷讲述主角初到山城的经历。
~~~

`vfs/storage.ts` 以最长匹配挂载定位实际文件，按完整路径段校验范围。读取校验项目路径包含关系、名称规范、链接、文件身份与大小，按严格 UTF-8 解码。`exist` 沿声明树判断目标是否存在。读取时可为已声明而缺失的资源补建空的实际文件，磁盘上的现有文件需通过目录声明进入资源树。`peek` 查询时跳过缺失文件的创建。宿主按分区校验名称、属性和容量，字节上限集中定义在 `src/shared/resource-limits.ts`。

`vfs/resource.ts` 负责分离原文、YAML 属性头和正文。有效属性头须以两条独立的 `---` 行包围 YAML 映射，属性支持可序列化值。解析失败的文件仍可带诊断读取，字段编辑要求合法属性头。正文保存保留原属性头，正文开头本身会形成属性头时加空属性头保持原正文。属性编辑保留正文及可保留的注释，按原换行风格序列化。原文读取保留 BOM、LF、CRLF 或 CR。文件分页按正文行计数，返回头部及选中行原文。

## 模块和调用入口

| 模块 | 入口和职责 |
| --- | --- |
| `src/main/project/vfs/index.ts` | `Vfs` 和 `ResourceTransaction`。读取、候选计算、提交和缓存发布由同项目串行执行 |
| `src/main/project/vfs/storage.ts` | 虚拟路径和文件提供层。范围判断、挂载解析、实际文件读取与校验 |
| `src/main/project/vfs/resource.ts` | 资源原文解析、属性修改、正文替换与原始行切分 |
| `src/main/project/project-vfs.ts` | `getProjectVfs` 装配并缓存项目池。`changeResources` 应用业务校验、挂接 AI 捕获与持久提交，返回 `{ value, changed }` |
| `src/main/project/project-lifecycle.ts` | 恢复提交后挂载资源，释放时取消搜索与统计，排空提交并关闭 VFS |
| `src/main/project/file-tree-service.ts` | 树查询、创建、排序、改名、移动、复制、删除和安全定位 |
| `src/main/project/manuscript-service.ts` | 正文快照、签名和 digest 校验、正文与关联属性保存、字面量搜索、另存 |
| `src/main/project/plot-service.ts`、`src/main/project/memory-service.ts`、`src/main/project/skill-service.ts` | 领域数据投影、操作与约束 |

`Vfs.read(path, offset?, limit?)` 返回 `{ path, kind, text, pagination, diagnostics }`。文件从第 1 行开始，默认每页 2000 行，负 `limit` 读取剩余行。目录返回原始目录描述和 `pagination: null`。需要遍历或操作多个资源时，`query` 提供 `exist`、`snapshot`、`peek`、`walk`，`transaction` 提供候选视图上的读取和变更。资源表示使用 `Snapshot`，业务模块按需投影到各自 DTO。`Vfs.listDirectory(path)` 按声明顺序列出直接子项，缺失路径或文件路径返回空列表。聊天补全经可信 `fs:listResourceDirectory` 获取名称、种类和虚拟路径，列表读取无需加载文件正文或创建缺失资源。

单次 `edit`、`attribute`、`removeAttribute`、`copy`、`move` 和 `delete` 可直接调用。事务内的 `declare` 通过父目录插入成员，位置使用从 0 开始的索引。`order` 接受完整直接成员序列。删除撤销父目录声明，实际文件保留。复制要求同分区且源目标不重叠，目标需可声明。移动在同一事务中复制到目标并撤销源声明。同目录改名保留原目录位置，跨目录移动追加到目标目录末尾。重新声明可重新访问保留的磁盘内容，复制会根据目标实际文件的基线建立或替换文件。

## 提交、初始化和通知

首次初始化从 `resources/ai/vfs/.directory.md` 和同一应用的 Skill 模板一次提交项目资源声明。后续项目打开使用已有声明。Skills 页的刷新操作经确认后先处理待保存的编辑，再调用 `refreshBundledSkills`。提交成功后发布 Skill 结构变更事件，页面据此重读列表和当前文件。Skill 调用开关通过 `disable-model-invocation` 属性保存，Definition 读取与模型发现通过项目池取得当前内容。

事务在队列内处理候选，执行容量与格式校验，再由宿主提交磁盘前后值。提交完成后更新池内缓存，失败时后续读取继续使用有效基线或等待项目恢复。普通写入已经在返回前经过提交。对话工具可向 `changeResources` 传入 `onFilesCommitted`，在提交成功后接收变动文件的虚拟路径与原文首尾值。`drain` 等待项目池的队列，`close` 阻止新增任务并在排空后释放资源池。提交异常和轮次文件对比见 [提交与审阅](resource-changes-design.md)。

UI 经 preload 和可信 IPC 调用领域服务。写入服务可返回 `ResourceMutation<T>`，成功提交后 IPC 为 `change` 补上授权的 `ProjectRef` 和递增 `revision`。文稿另存与资源定位通过宿主提供选择文件和打开资源管理器的回调。Agent 通过宿主业务工具进入同一项目池，工具授权、参数及模型输出各自由工具层负责。

`verify:vfs` 覆盖挂载、文件和目录的属性与正文、声明、结构变更、容量、提交恢复及轮次文件对比。`verify:project-identity` 覆盖授权、事件和另存，`verify:vfs-ui` 覆盖真实界面读写。进程依赖见 [项目结构](project-structure.md)。
