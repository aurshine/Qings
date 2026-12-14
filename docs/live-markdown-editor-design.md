# 统一 Markdown 编辑器

## 组件职责与接口

`src/renderer/src/components/markdown-editor/MarkdownEditor.tsx` 是四区共用的编辑入口。`src/renderer/src/components/markdown-editor/editor-contract.ts` 定义工作文本、`onChange`、文档身份、排版、只读状态、选区回调和定位命令。文件页面提供领域保存函数，编辑器维护文本交互并回传正文。

| 文件 | 职责 |
| --- | --- |
| `src/renderer/src/components/markdown-editor/CodeMirrorAdapter.ts` | 持有一个 CodeMirror 实例，装配源文档状态、Markdown 装饰、输入、查找、只读、撤销和视图状态 |
| `src/renderer/src/components/markdown-editor/source-text.ts` | 记录原始换行并随文本事务和撤销历史更新，按源格式序列化正文 |
| `src/renderer/src/components/markdown-editor/reference-state.ts` | 在文档事务中映射助手引用行，按非空来源行绘制高亮 |
| `src/renderer/src/components/markdown-editor/external-changes.ts` | 把外部正文更新转换成文本变化和位置映射所需的变更集 |
| `src/renderer/src/components/markdown-editor/search-panel.ts` | 使用 CodeMirror 搜索命令，提供紧凑查找替换与输入法约束 |
| `src/renderer/src/components/markdown-editor/preview-interactions.ts` | 根据语法树补充分隔线、引用、列表标记和任务复选框 |
| `src/renderer/src/components/markdown-editor/editor-theme.css` | 消费全局主题令牌与文档排版，定义编辑、预览、行号、查找表面和滚动条 |

活动源行显示 Markdown 语法，其他区域通过装饰呈现轻量预览。CodeMirror 的文档状态持有原始工作文本，VFS 在主进程负责解析属性头、给界面提供正文并把正文保存合回原始资源。工作副本、恢复稿和保存分别由文档会话及领域 writer 负责。[工作副本的状态归属](project-structure.md#边界与状态归属)

CodeMirror 在正文变更时根据原始换行生成一份源文本，供保存、引用映射和外部更新比对共用。选区、批注和排版变化沿用当前源文本。编辑器根据 CodeMirror 文档行数调整行号栏，阅读视图单独计算源行数。

分隔线在非活动行显示为横线。引用块的源行使用连续左边线，非活动行隐藏 `>` 和随后的一个空格。分隔线和引用都以 Markdown 语法树为准，转义标记和代码保留原样。

## 刷新与保存

正文、幕后企划和记忆使用 `readManuscript(path, projectRef, knownDigest?)`。普通打开读取正文与原文摘要。聚焦、轮询和项目资源通知可带上已观察到的摘要来刷新。刷新从磁盘读取已声明资源，返回更新后的正文和摘要、`unchanged` 或 `missing`。保存使用已保存基线的原文摘要，并在提交时再次核对磁盘。

文档会话在恢复稿读取成功后记录初始版本。切换或保存时，正文已保存且恢复稿已同步的会话跳过写入和保存状态通知。撤销到已保存内容后，如果恢复稿仍有旧输入，仍需清理。

磁盘有新内容时，干净的工作副本读取新版本，含未保存输入的工作副本进入冲突处理。外部移除目录声明时，编辑器保留当前未保存输入供另存。应用内删除仍按文档会话的删除流程退出并清理恢复稿。

## 坐标与输入

CodeMirror 将 CRLF、LF 和 CR 都识别为逻辑换行，Markdown 解析与行号共用该行结构。编辑器保留原有分隔符，包括同一文件中的混合换行。新增、粘贴和拖入的换行采用正文读入时确定的格式，按 CRLF、LF、CR 的顺序选取文件中已有的一种，空白文件默认 LF。撤销恢复被删掉的原始分隔符。折行不增加行号。持久视图采用 `body-lines-v1`，记录行、列及滚动位置。外部正文更新时映射光标、引用和视图位置。

工作台的搜索跳行指令带有命中文稿的虚拟地址，命中时优先定位目标行。普通打开文稿时恢复该文稿自己的视图状态。

IME 输入、待完成的预览编辑和切换或关闭之间共享输入屏障。只读通过编辑器配置与事务过滤限制写入，同时保留选择、查看与查找。Ctrl+F 打开查找，Ctrl+H 打开替换，Enter 和 Shift+Enter 定位结果，Esc 关闭并返回正文。

正文、幕后企划、记忆和 Skill 使用 CodeMirror 滚动容器。纵向滑块按可见区域与全文的比例缩放，和右栏企划阅读视图共用 `writing-layout.ts` 中的 80 CSS 像素最小长度及文档滚动条主题色。

## 正文批注

正文选区变化只更新编辑器和页脚计数。右键选择「添加批注」时，右栏自动打开「批注」的「待处理」列表，光标进入所选摘录下方的输入框。编辑已有批注时直接在对应条目内输入。点击「保存批注」或按 Ctrl/Cmd + Enter 提交，Esc 取消本次输入。未提交的文字在当前项目内切换页签、收起面板时保留，关闭或切换项目时丢弃。新建批注的摘录在输入期间跟随正文变化，提交后才持久化并可勾选。

每条批注有独立标识、文稿地址、最初摘录、最近摘录、位置、作者意见及处理状态。行内和跨行选择都保留精确范围。待处理且定位有效的批注在正文显示下划线，点击可打开右栏对应条目。点击右栏摘录可打开对应文稿并将光标移至起点。处理状态由作者切换。

位置按 CodeMirror 逻辑换行和 UTF-16 计数，偏移从 0 开始，行列从 1 开始。编辑事务映射范围，边界插入排除在外，范围内的修改更新最近摘录。当前文稿的外部变更沿用正文差异映射，切到全页助手时也生效。范围被删除、变为空白或被更大的替换吞没时保留批注并标记失联。重开文稿时校验原位置的摘录，无法匹配则失联，不按同文搜索迁移。项目文件操作通知中的旧地址用于更新移动或改名的文稿及目录下的批注，删除通知使对应条目失联。

批注使用独立的项目文档会话和恢复草稿。主进程验证项目身份及正文地址，按文件内容摘要检查版本，原子写入项目根目录的 `annotations.json`。单项目批注文件上限为 7 MiB，给恢复草稿中的工作值和基线留出空间。批注不进入 Markdown、阅读位置缓存或 VFS 资源。

作者可以勾选多处批注交给现有助手。待发送列表按标识取最新意见和摘录，支持移除，切换聊天草稿时清空。发送时先解析聊天引用，再把各条批注的地址、位置或失联状态、摘录及意见追加到本轮消息，历史和重试使用本轮快照。批注不改变工具权限或写入范围，发送后仍保留。

## 依赖与验证

CodeMirror 提供状态、事务、装饰和搜索，`codemirror-live-markdown` 提供行级预览。版本以 package.json 为准。项目补丁随锁定依赖一起安装，升级时复查输入、预览和表格事务行为。[CodeMirror API](https://codemirror.net/docs/ref/)

`verify:live-markdown-editor` 检查真实 Electron 的主题、分隔线和引用预览、源行、高亮、混合换行的原文与撤销、IME、粘贴、外部文档更新、长文档滑块拖动和查找替换。`verify:chat-mention-ui` 检查引用交接及发送快照。`verify:reading-interactions` 检查只读阅读交互。
