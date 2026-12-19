# 工作台、主题与公共界面

## 样式所有权

| 入口 | 职责 |
| --- | --- |
| `src/shared/app-themes.ts` | 内置主题 ID、名称、明暗、样式和基础调色板。主进程用同一目录校验项目设置 |
| `src/renderer/src/themes/appThemes.ts`、`src/renderer/src/hooks/useAppTheme.ts` | 派生语义色并在绘制前将令牌应用到文档根元素。外观预览对各自的预览区域应用同一份令牌 |
| `src/renderer/src/themes/monacoTheme.ts` | 文件对比使用的 Monaco 适配器，映射正文、行号、选区和增删标记 |
| `src/renderer/src/styles/ui.css` | 圆角、字体和浮层阴影令牌，公共控件、通知及 Tailwind 映射 |
| `src/renderer/src/features/settings/AppearanceSection.tsx`、`BackgroundPreview.tsx`、`appearance.css` | 背景选择和拖放、工作台缩略预览、主题筛选及手动配色 |
| `src/renderer/src/styles/glass.css` | 工作台的纯色与背景图两种表面 |
| `src/renderer/src/workbench.css` | 导航、侧栏、正文和伴随面板的空间分配及窄窗定位 |
| `src/renderer/src/styles/documents.css`、`src/renderer/src/styles/writing-fonts.css` | 文稿布局、排版和离线字体 |
| `src/renderer/src/styles/index.css` | 全局样式入口，声明 Tailwind 的扫描范围和默认字体栈 |

`src/renderer/src/App.tsx` 组合工作台表面。未设置图片时，工作区使用不透明的主题表面，宽窗的正文与右栏组成一张连续的阅读面。设置图片时，工作台与外观预览通过 `backgroundStyle` 共用铺放、构图和强度，`data-background` 开启模糊、半透明分栏及边缘高光。正文底色比两翼更实，导航和文件树透出更多背景。空白页和无图预览使用 `components/Landscape.tsx` 随主题着色的山水图案。外观配置和编辑视图位置持久化到各自项目。[项目名称、界面状态和资源资产](project-structure.md#主进程模块与公开入口)

工作区导航在宽窗中显示图标和简短名称，在窄窗或低高度窗口中保留图标与可访问名称。窄窗可以点击侧栏外的遮罩关闭导航浮层，选择设置分类后也会收起侧栏。文稿空白页可直接打开项目或新建文件。正文工具栏提供展开右栏的按钮。

「设置 → 排版」按文字、版面和显示分组，使用示例正文实时预览排版。调整和恢复默认值仅作用于当前作品，沿用项目界面状态中的 `writingPreferences`。未打开作品时提示先打开作品。

右键添加批注或点击正文中标出的摘录会打开右侧[批注面板](live-markdown-editor-design.md#正文批注)。作者可在面板中勾选多条意见交给助手。

`src/renderer/src/components/WorkbenchCompanion.tsx` 维护写作助手、批注和幕后企划三个页签与挂载状态。宽窗中，左侧资源栏收起时保留挂载并设置 `hidden`。右栏若已展开，会接收左栏腾出的全部宽度，包括背景图主题下的左栏外边距，正文区域宽度和换行保持一致。右栏收起时，文稿可使用释放的空间。窄窗中，左栏以浮层显示，右栏与正文上下排列。从文件树或搜索命中成功打开文稿后收起窄窗左栏，保留查询和滚动位置。全页会话与侧栏共用聊天状态。

宽窗右栏展开时，滚动条贴着正文面板内侧右缘。背景图主题的正文与右栏之间保留 8 像素间距，纯色主题沿用连续表面和细分界线。`documents.css` 在 CodeMirror 滚动容器内部保留文稿设定的行宽和对齐方式。[CodeMirror 滚动容器样式](https://codemirror.net/examples/styling/#overflow-and-scrolling)

`src/renderer/src/features/editor/FileExplorer.tsx` 的标题、导航和文件树共用侧栏表面。标题与文件树根级图标对齐，常驻搜索框与分区根目录的新建文稿、新建文件夹按钮共用一行。命中摘录在原文件树内缩进显示。[文件树过滤](resource-search-design.md)正文显示项目名称和项目操作，幕后企划与记忆显示分区名称。文件列表随资源变更更新。

文件树的目录、文件和左侧导航按钮共用 `ui.css` 的悬停样式。悬停底色与文字、图标的强调色随当前主题更新。选中的文件保留选中底色和字重，当前工作区保留左侧标记。拖到目录正文所在行的内部时，以整行描边表示移入。排序插入线标在同级条目之间，展开目录的尾部边界位于整组子项之后。移动成功后展开目标路径，滚动并短暂标出新位置。目录箭头有独立的点击区，悬停时沿用整行高亮。右键或按 Shift+F10 打开文件操作菜单，可用「移动到…」「上移」和「下移」调整位置，也可将资源移回分区根目录。

## 主题切换

「设置 → 外观」顶部显示当前主题名。点击「上传图片」或将图片拖入背景区即可使用。无图时或未进入构图时也可点击预览选图。「专注」「均衡」「通透」同时设置背景强度、界面透明度与模糊。新作品默认「均衡」，已有作品保留已保存的参数。选中态由三个数值推导，细调后与预设都不同则取消高亮。预设不改变构图和主题跟随偏好。

「细调」内可分别调节图片强度、面板透明程度与正文模糊半径。范围由 `src/shared/project-ui-state.ts` 中的 `BACKGROUND_LIMITS` 定义，主进程校验后按作品合并保存。界面透明度是各区透出程度的统一调节量，导航、文件树、右栏、正文依次减少透出、增加模糊。`appThemes.ts` 按每套主题的正文色和底色，用黑白两端估算最不利背景，给正文底色设最低覆盖比例。计算时预留合成取整余量，目标为[普通文字对比度 4.5∶1](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)。这项约束只针对正文基础文字。

预览采用示例文字和简化分栏，根据窗口比例换算平铺尺寸和模糊半径，窄窗改为上下分栏，背景与工作台共用裁切、平铺、分栏色和模糊规则。铺满时展开「细调」可缩放、拖动预览或用方向键移动图片，Shift 加大步幅。位置按[图片与容器的尺寸差](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/background-position)归一化，只有溢出的方向可以平移。缩放与背景使用同一定位点，避免移出图像边缘。包含与平铺居中显示，切回铺满可恢复构图。「恢复居中」、成功换图或清除图片会重置缩放和位置。

「界面主题」可按全部、浅色或深色筛选，筛选不更改已选主题。

在「设置 → 外观」中，内置主题按「浅色」与「深色」各 13 套分组展示，面向长时阅读与写作降低刺眼高对比与纯黑白眩光，并在色温、色相、明暗与风格上保持明确区分度。选择主题后，工作台与菜单、对话框、通知、Markdown 编辑器和用量图表通过文档根元素同步更新。切换期间暂停颜色过渡，避免同一帧混用两套配色。主题 ID 随项目保存，在重新打开项目时恢复。设置卡片用色块和示意线预览对应主题的表面、侧栏、选区、强调色和圆角。

每套主题指定明暗方案以及清晰、柔和、纸本三种样式之一。样式决定控件和浮层圆角、标题字体与浮层阴影。纸本使用衬线标题，正文编辑区使用项目各自的写作排版设置。组件使用语义令牌表达表面、强调、选中、警告或状态，图标沿用所在控件颜色。工作台空间分配、字号层级及正文排版仍由各自模块负责。

「主题跟随背景」默认开启。手动选主题会关闭跟随并取消进行中的匹配，后续换图不再调用匹配 Worker。重新开启时立即匹配当前图片。「细调」中的「重新匹配」仅执行一次，不改变开关。

开启跟随后上传自定义背景时，`useProjectAppearance` 先通过项目桥校验并保存图片，再并行准备显示用的图片和匹配主题。准备期间继续显示原背景与主题，完成后在同一次渲染中应用两项变更。`background-theme.worker.ts` 在本地解码，以最长边 64 像素为上限采样完整图片。`selectBackgroundTheme.ts` 以透明度加权的 [Oklab](https://www.w3.org/TR/css-color-4/#ok-lab) 平均明度选择明暗组，以相邻色相区间累计的有效像素权重选择代表色，再与组内主题的背景色及强调色比较。图片以中性色为主或缺乏足够集中的色相时，按明暗选择云灰白瓷或石墨暗房。色相聚合借鉴 [Material Color Utilities 的色彩排序](https://github.com/material-foundation/material-color-utilities/blob/main/typescript/score/score.ts)，沿用 Qings 的内置调色板与 Worker。

分析失败或图片全透明时沿用当前主题。匹配结果复用手动主题的项目保存路径，加载已有背景时直接恢复项目主题。「重新匹配」把当前项目已加载的背景数据交给同一个 Worker 解码和分析，无需重传或重写图片。无法提取配色时保留当前主题并反馈失败。准备过程中可手动选主题，取消自动匹配后仍会应用新背景。背景上传与清除操作依次完成，切换项目会取消未完成的匹配，离开外观页后仍可完成当前项目的匹配。

主题映射借鉴 [VS Code 的工作台主题服务](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/services/themes/browser/workbenchThemeService.ts) 和 [Radix Themes 的圆角尺度](https://github.com/radix-ui/themes/blob/main/packages/radix-ui-themes/src/styles/tokens/radius.css)。Qings 保留自己的样式和项目存储。

## 控件与可访问性

`src/renderer/src/components/ui/` 提供公共按钮、下拉列表、弹层和菜单。`src/renderer/src/components/ui/ContextMenu.tsx` 提供右键和键盘入口，领域页面负责各自的操作与授权。菜单和对话框维护焦点、Esc 关闭和视口内定位。危险操作沿用公共语义色。按钮保留可读标签及键盘焦点，说明文字和悬停提示按仓库界面约定处理。

粗指针或无悬停能力的环境会增大文件树和聊天操作的点击区域。消息下方的图标操作栏始终可见。分支按钮用主题强调色作为底色，版本切换保留数字，所有图标按钮提供无障碍名称。

`src/renderer/src/components/ToastNotification.tsx` 呈现通知，`src/renderer/src/utils/toastManager.tsx` 通过 showError 显示操作名称和可用的错误消息。通知移除 IPC 包装并对错误消息脱敏，标题和详情各最多显示两行，含详情的通知会延长显示时间。堆栈与诊断经过脱敏后写入本地日志。编辑器保留重试、恢复与冲突处理的操作按钮。滚动条、错误通知、关闭确认和表面颜色在不同页签共用。

## 验证

`verify:ui-system` 覆盖所有主题的控件对比度、最大透明度下黑白背景的正文对比度、三种样式、无图及有图表面和弹层。`verify:vfs-ui` 在实际外观入口用多色、灰阶、含透明像素的图片验证 Worker 匹配、同步应用、跟随与手动覆盖、预设与构图、重新加载恢复，也覆盖页面布局、目录与文件和左侧导航的悬停、资源菜单和文稿工具栏。`verify:live-markdown-editor` 和 `verify:manuscript-diff-ui` 检查编辑器及已打开的文件对比主题。`verify:chat-usage-ui` 检查模型与思考控件和聊天导航的宽窄窗表现。`verify:window-close-ui` 检查主题、焦点与键盘交互。
