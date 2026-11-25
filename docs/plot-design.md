# 剧情草图

剧情链把一话或更长篇幅中的分段企划按发展顺序排列。剧情草图承载事件推进、台词、人物行动意图、设计意图及伏笔。剧情类型表示已采用的设计，设定承载世界观和角色参考，灵感存放未形成明确方案的想法，其他按内容使用。读者已知的信息仍以对应正文为依据，预先理解企划时遵守作者指定的阅读截止位置。

## 地址、顺序和内容

`/sketch/<链名>` 是剧情链目录，`/sketch/<链名>/<标题>.md` 是草图。实际 Markdown 存在 `.Qings/vfs/sketch/`，每层目录的 `children` 声明成员和顺序。返回给界面的 `id`、`chainId` 与 `sketchIds` 使用相应的虚拟地址。草图标题来自文件名，摘要和 `contentRevision` 来自正文，`digest` 取完整原文供版本校验。

草图可通过 YAML `type` 使用剧情、设定、灵感或其他四种属性值，未设置时展示为其他。正文编辑以正文及版本为输入，写入经过 VFS 的属性格式和容量校验。改名和跨链移动改变虚拟地址，草图和剧情链改名时保留各自的列表位置。链删除撤销链的声明，草图的可见范围随其父目录变化。 [VFS 设计](vfs-module-design.md)

## 领域接口与界面

`src/main/project/plot-service.ts` 提供 `listPlotSketches`、`readPlotSketch`、`searchPlotSketches`。列表返回链与草图摘要，详情加载正文。搜索可选限定链，返回文件命中与读取失败列表。结构操作通过 `createPlotSketchChain`、`renamePlotSketchChain`、`deletePlotSketchChain`、`configurePlotChains` 和 `setPlotSketchChainOrder` 维护。草图新增、复制、编辑和删除通过 `createPlotSketch`、`updatePlotSketch`、`deletePlotSketch` 完成。详情写入比对原文摘要，重排接受完整成员序列，改名和编辑可共同提交。

纯重排通过 VFS 更新目标目录的 `children`。剧情链重排校验 `/sketch` 的有序链地址，链内草图重排校验该链目录的摘要。两者只读取目录，提交结果携带新链顺序或更新后的链。跨链移动仍按草图地址变更生成草图库增量。

`src/main/ipc/sketches.ts` 注册 `plotSketch:*` 并附加项目引用与 revision。变更返回 `PlotCommitReply`，提交成功时带草图库增量。全页 `PlotSketchWorkspace` 用草图库编辑，`PlotSketchReader` 提供侧栏只读导航，`plot-library-store.ts` 负责项目隔离的缓存与增量刷新。纯重排的资源通知携带顺序增量，界面直接应用到缓存中的草图库。工作台通过剧情功能的 `index.ts` 组装界面。打开恢复草稿时显示恢复的正文，同一轮内重新订阅会话会取消离开编辑器触发的保存。继续编辑、手动保存或实际离开编辑器都会按会话规则提交。

打开草图时，导航为编辑会话分配独立于虚拟地址的标识。标题沿用防抖自动保存，也可在失焦或手动保存时提交。改名期间，即使草图库先收到结构变更通知，工作区也保留当前编辑页。提交成功后，列表选中地址、后续保存和恢复草稿切到新地址，编辑器实例、焦点、滚动位置和撤销历史延续。保存途中新增的修改由同一会话继续写入。重名等保存失败保留当前输入，在当前草图地址下保存恢复草稿。

全页列表和只读侧栏的草图卡片在标题右侧显示类型标签。两处共用 `plot-sketch-workspace.css` 的分类配色：剧情用玫瑰粉，设定用青绿，灵感用琥珀黄，其他使用主题的次要文字色。圆点与文字同色，标签颜色由全局主题提供，并随配色调整对比度，标签底色由文字色与主题底色混合。

## Agent 检索

Agent 根据文稿中的人物、事件、物件或台词，在 `/sketch` 用 `search` 定位草图，再用 `read` 查阅原文。剧情链目录的 `children` 提供查阅链内企划的顺序。判断事件是否已经发生，以作者指定阅读范围内的正文为准。 [资源检索与统计](resource-search-design.md)

Agent 经授权的查询和变更工具操作同一项目草图库。AI 提交由 [资源审阅](resource-changes-design.md) 记录。

`verify:vfs` 检查目录、草图检索、资源格式及纯重排行为，覆盖草图正文读取次数、旧版本冲突和重开后的顺序。`verify:vfs-ui` 检查拖动重排后从通知更新顺序，以及草图编辑与检索，覆盖改名通知先于保存回复、连续改名、正文续写与撤销、重名失败及新地址的编辑位置。`verify:document-sessions` 检查恢复草稿切换地址时的写入顺序和失败重试。`verify:atomic-write` 覆盖 Windows 共享读取下的草图替换、拒绝共享删除以及草图版本冲突，`verify:display-performance` 验证大列表下的连续阅读。
