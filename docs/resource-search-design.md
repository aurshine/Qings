# 项目资源搜索与文稿统计

正则搜索、侧栏字面量搜索和文稿字符统计共享 [项目 VFS](vfs-module-design.md) 的正文快照。`src/main/project/search/resource-text-worker.ts` 分别执行匹配或计数，宿主服务管理资源读取、权限和任务生命周期。

## 项目搜索接口

`src/main/project/search/project-search-service.ts` 提供 `searchProject(root, authorization, input, options?)`。授权包含分区集合和可选文稿范围。`input` 含 `path`、`query` 和可选 `offset`、`limit`。查询路径可以是文件、目录或 `/`。调用方可通过 `requireDirectory` 要求目标声明为目录，搜索在采集正文前校验类型。根查询匹配根目录正文并遍历可访问的分区。路径匹配按完整路径段，获准访问记忆分区时可查询 `/memory/memory.md`。

`src/shared/search.ts` 定义请求、结果和正则编译规则。`query` 是 JavaScript Unicode 正则源码，使用 `u` 标志，区分大小写。搜索逐行匹配已保存的 Markdown 正文，先匹配当前目录的正文，再按声明顺序递归匹配其成员。一行命中一次，返回资源的绝对虚拟地址 `path`、正文的 1 基 `line` 和无行尾分隔符的 `text`。目录命中使用目录自身的地址，例如 `/backstage/主线`。`offset` 默认 1，`limit` 默认 50，负数收集后续全部命中。

响应包含 `hits`、`errors` 和 `pagination`。`total` 计入可读取资源中页内和页外全部命中。子资源读取失败放入 `errors`，显式目标读取失败时查询报错。跨页时以各请求取得的当前正文为准。页内结果的估算容量超过 64 MiB 时返回错误，可减小 `limit` 或收窄范围重试。

## 调用路径与执行限制

| 调用方 | 项目服务与结果 |
| --- | --- |
| Agent `search` | 工具在 `src/main/llm/tools/search.ts` 校验参数及绑定分区授权，经 `searchProject` 执行 |
| 正文、幕后企划和记忆侧栏 | `FileExplorer` 的搜索页签直接搜索当前分区内可打开的文件和子目录正文。可信 `manuscript:search` 转给 `manuscript-service.searchManuscripts`，调用 `searchLiteralResourceText` 转义字面量并返回 `results` 与 `complete` |

每次搜索在项目队列内按声明顺序采集已保存的正文。采集完成后释放队列，再将正文逐份发给独立 Worker 执行匹配及分页。匹配期间可以提交保存，本次结果仍使用采集时取得的文本。取消请求、项目释放、Worker 出错或一轮通信 30 秒未完成都会终止本次任务。项目释放等待后台搜索收尾。使用 Node Worker 使执行正则的线程可终止，保留 JavaScript 的正则语法。 [Node Worker 线程](https://github.com/nodejs/node/blob/main/doc/api/worker_threads.md)

## 侧栏搜索

`FileExplorer` 分别记住文件树与搜索结果的滚动位置。`useManuscriptSearch.ts` 按项目、分区和查询词保留当前查询及结果，页签往返保留分组折叠状态，分区资源变更后重新检索。命中预览从关键词附近截取并高亮匹配，点击结果跳到对应正文行。查询失败提供就地重试，部分结果显示覆盖提示，完整查询结果为空时显示零命中。

## 字数统计

`src/main/project/vfs-statistics.ts` 的 `getProjectWritingStatistics(root, paths?)` 返回 `{ total, files }`，以虚拟文稿地址为键。统计使用 `src/shared/character-count.ts`，计数范围为去除空白后的 Unicode 码点，包含正文中的标点和 Markdown 语法。属性头修改可复用原正文字数。同项目同选集并发请求复用在途任务，计数按正文摘要复用，缓存上限为 4096 项。资源释放终止在途计数并释放缓存。

后台统计以磁盘中的正文为准。提供 `paths` 时只读取指定的已声明资源，目录和未声明地址省略。全书统计遍历正文树。当前编辑器可用工作值显示即时变化。

`verify:vfs` 验证搜索范围、正文行、指定路径计数，以及 Worker 等待时的并发保存和本次搜索的文本视图。`verify:vfs-ui` 验证三个侧栏的正文查询、分区范围和命中跳转。工具参数与输出由 `verify:pi-schemas` 和 `verify:tool-result-projections` 检查。
