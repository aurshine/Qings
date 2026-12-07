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

分隔线在非活动行显示为横线。引用块的源行使用连续左边线，非活动行隐藏 `>` 和随后的一个空格。分隔线和引用都以 Markdown 语法树为准，转义标记和代码保留原样。

## 刷新与保存

正文、幕后企划和记忆使用 `readManuscript(path, projectRef, knownDigest?)`。普通打开读取正文与原文摘要。聚焦、轮询和项目资源通知可带上已观察到的摘要来刷新。刷新从磁盘读取已声明资源，返回更新后的正文和摘要、`unchanged` 或 `missing`。保存使用已保存基线的原文摘要，并在提交时再次核对磁盘。

磁盘有新内容时，干净的工作副本读取新版本，含未保存输入的工作副本进入冲突处理。外部移除目录声明时，编辑器保留当前未保存输入供另存。应用内删除仍按文档会话的删除流程退出并清理恢复稿。

## 坐标与输入

CodeMirror 将 CRLF、LF 和 CR 都识别为逻辑换行，Markdown 解析与行号共用该行结构。编辑器保留原有分隔符，包括同一文件中的混合换行。新增、粘贴和拖入的换行采用正文读入时确定的格式，按 CRLF、LF、CR 的顺序选取文件中已有的一种，空白文件默认 LF。撤销恢复被删掉的原始分隔符。折行不增加行号。持久视图采用 `body-lines-v1`，记录行、列及滚动位置。外部正文更新时映射光标、引用和视图位置。

工作台的搜索跳行指令带有命中文稿的虚拟地址，命中时优先定位目标行。普通打开文稿时恢复该文稿自己的视图状态。

向助手引用时扩展至完整源行，选区携带所属资源的完整虚拟路径、UTF-16 偏移及一基行号。后续编辑根据变更集映射引用，原范围被删、变为空白或被更大的替换覆盖时清除。高亮覆盖文字本身，引用保留范围内的空行。工作台负责把选区交给助手，聊天提交时复制选区作为本轮快照。[AI 会话](ai-runtime.md)

IME 输入、待完成的预览编辑和切换或关闭之间共享输入屏障。只读通过编辑器配置与事务过滤限制写入，同时保留选择、查看与查找。Ctrl+F 打开查找，Ctrl+H 打开替换，Enter 和 Shift+Enter 定位结果，Esc 关闭并返回正文。

正文、幕后企划、记忆和 Skill 使用 CodeMirror 滚动容器。纵向滑块按可见区域与全文的比例缩放，和右栏企划阅读视图共用 `writing-layout.ts` 中的 80 CSS 像素最小长度及文档滚动条主题色。

## 依赖与验证

CodeMirror 提供状态、事务、装饰和搜索，`codemirror-live-markdown` 提供行级预览。版本以 package.json 为准。项目补丁随锁定依赖一起安装，升级时复查输入、预览和表格事务行为。[CodeMirror API](https://codemirror.net/docs/ref/)

`verify:live-markdown-editor` 检查真实 Electron 的主题、分隔线和引用预览、源行、高亮、混合换行的原文与撤销、IME、粘贴、外部文档更新、长文档滑块拖动和查找替换。`verify:chat-mention-ui` 检查引用交接及发送快照。`verify:reading-interactions` 检查只读阅读交互。
