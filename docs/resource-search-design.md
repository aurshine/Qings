# 项目资源搜索与文稿统计

正则搜索、侧栏字面量搜索和文稿字符统计共享 [项目 VFS](vfs-module-design.md) 的正文快照。`src/main/project/search/resource-text-worker.ts` 分别执行匹配或计数，宿主服务管理资源读取、权限和任务生命周期。

## 项目搜索接口

`src/main/project/search/project-search-service.ts` 提供 `searchProject(root, authorization, input, signal?)`。授权包含分区集合和可选文稿范围。`input` 含 `path`、`query` 和可选 `offset`、`limit`。查询路径可以是具体文件、递归目录或 `/`，根查询合并可访问分区。路径匹配按完整路径段，获准访问记忆分区时可查询 `/memory/memory.md`。

`src/shared/search.ts` 定义请求、结果和正则编译规则。`query` 是 JavaScript Unicode 正则源码，使用 `u` 标志和区分大小写的逐行匹配。仅匹配 VFS 文件正文。一行命中一次，返回 `path`、正文的 1 基 `line` 和无行尾分隔符的 `text`，按目录声明顺序和行号排列。`offset` 默认 1，`limit` 默认 50，负数收集后续全部命中。

响应包含 `hits`、`errors` 和 `pagination`。`total` 计入可读取文件中页内和页外全部命中。子资源读取失败放入 `errors`，显式目标读取失败时查询报错。跨页时以各请求取得的当前正文为准。页内结果的估算容量超过 64 MiB 时返回错误，可减小 `limit` 或收窄范围重试。

## 调用路径与执行限制

| 调用方 | 项目服务与结果 |
| --- | --- |
| Agent `search` | 工具在 `src/main/llm/tools/search.ts` 校验参数及绑定分区授权，经 `searchProject` 执行 |
| 文稿侧栏 | 可信 `manuscript:search` 转给 `manuscript-service.searchManuscripts`，调用 `searchLiteralResourceText` 转义字面量，在 `/fiction` 搜索并返回 `results` 与 `complete` |
| 剧情草图 | `plot-service.searchPlotSketches` 用同一字面量入口搜索草图区或指定链，返回命中草图地址 `ids` 和读取失败路径 `incomplete` |

每次搜索在项目池读取队列内取资源快照，将正文逐份发给独立 Worker。Worker 执行正则以及分页。取消请求、项目释放、Worker 出错或一轮通信 30 秒未完成都会终止本次任务。项目释放等待后台搜索收尾。使用 Node Worker 使执行正则的线程可终止，保留 JavaScript 的正则语法。 [Node Worker 线程](https://github.com/nodejs/node/blob/main/doc/api/worker_threads.md)

## 字数统计

`src/main/project/vfs-statistics.ts` 的 `getProjectWritingStatistics(root, paths?)` 返回 `{ total, files }`，以虚拟文稿地址为键。统计使用 `src/shared/character-count.ts`，计数范围为去除空白后的 Unicode 码点，包含正文中的标点和 Markdown 语法。属性头修改可复用原正文字数。同项目同选集并发请求复用在途任务，计数按正文摘要复用，缓存上限为 4096 项。资源释放终止在途计数并释放缓存。

文稿侧栏在 `useManuscriptSearch.ts` 管理请求代次和分组，可折叠结果，点击命中跳到对应正文行。后台统计以项目池中的正文为准，当前编辑器可用工作值显示即时变化。

`verify:vfs` 验证搜索范围、正文行及字数。`verify:vfs-ui` 验证侧栏字面量查询和搜索结果状态。工具参数与输出由 `verify:pi-schemas` 和 `verify:tool-result-projections` 检查。
