# 统一 Markdown 编辑器

## 组件职责与接口

`src/renderer/src/components/markdown-editor/MarkdownEditor.tsx` 是四区共用的编辑入口。`src/renderer/src/components/markdown-editor/editor-contract.ts` 定义工作文本、`onChange`、文档身份、排版、只读状态、选区回调和定位命令。文件页面提供领域保存函数，编辑器维护文本交互并回传正文。

| 文件 | 职责 |
| --- | --- |
| `src/renderer/src/components/markdown-editor/CodeMirrorAdapter.ts` | 持有一个 CodeMirror 实例，装配源文档状态、Markdown 装饰、输入、查找、只读、撤销和视图状态 |
| `src/renderer/src/components/markdown-editor/reference-state.ts` | 在文档事务中映射助手引用行，按非空来源行绘制高亮 |
| `src/renderer/src/components/markdown-editor/external-changes.ts` | 把外部正文更新转换成文本变化和位置映射所需的变更集 |
| `src/renderer/src/components/markdown-editor/search-panel.ts` | 使用 CodeMirror 搜索命令，提供紧凑查找替换与输入法约束 |
| `src/renderer/src/components/markdown-editor/preview-interactions.ts` | 管理预览里的任务、列表等交互 |
| `src/renderer/src/components/markdown-editor/editor-theme.css` | 消费全局主题令牌与文档排版，定义编辑、预览、行号和查找表面 |

活动源行显示 Markdown 语法，其他区域通过装饰呈现轻量预览。CodeMirror 的文档状态持有原始工作文本，VFS 在主进程负责解析属性头、给界面提供正文并把正文保存合回原始资源。工作副本、恢复稿和保存分别由文档会话及领域 writer 负责。[工作副本的状态归属](project-structure.md#边界与状态归属)

## 坐标与输入

编辑器保留文档的换行分隔符，将外部粘贴和拖入文本的 CRLF、LF、CR 适配为当前格式。源行以逻辑行计数，折行不增加行号。持久视图采用 `body-lines-v1`，记录行、列及滚动位置。外部正文更新时映射光标、引用和视图位置。

向助手引用时扩展至完整源行，选区携带所属资源的完整虚拟路径、UTF-16 偏移及一基行号。后续编辑根据变更集映射引用，原范围被删、变为空白或被更大的替换覆盖时清除。高亮覆盖文字本身，引用保留范围内的空行。工作台负责把选区交给助手，聊天提交时复制选区作为本轮快照。[AI 会话](ai-runtime.md)

IME 输入、待完成的预览编辑和切换或关闭之间共享输入屏障。只读通过编辑器配置与事务过滤限制写入，同时保留选择、查看与查找。Ctrl+F 打开查找，Ctrl+H 打开替换，Enter 和 Shift+Enter 定位结果，Esc 关闭并返回正文。

## 依赖与验证

CodeMirror 提供状态、事务、装饰和搜索，`codemirror-live-markdown` 提供行级预览。版本以 package.json 为准。项目补丁随锁定依赖一起安装，升级时复查输入、预览和表格事务行为。[CodeMirror API](https://codemirror.net/docs/ref/)

`verify:live-markdown-editor` 检查真实 Electron 的主题、源行、高亮、换行、IME、粘贴、外部文档更新和查找替换。`verify:chat-mention-ui` 检查引用交接及发送快照。`verify:reading-interactions` 检查只读阅读交互。
