# H3 Ref2VA 六字段适配

用于已有镜头画面参考的多模态任务及已确认的 Ref2VA 扩展工作流；先按 [画面参考规则](/skill/media-design/references/production-and-handoffs.md#画面参考规则) 实收核验所需首帧和新增画面图，不接受仅角色身份图加文字场景的生产路线。先遵守 [H3 共同规则](minimax-h3-translator.md) 的时间线、说话者、声音、素材状态与 ComfyUI 绑定边界；此处只补六字段差异。不加基础模式的对齐首行。

本资料只补 Ref2VA 的标签、字段与引用保留关系。首帧就绪属于 Qings 制作要求，不是六字段语法要求。

## 标签与职责

`subject_definitions` 每行定义需要独立追踪的引用：

- `<Subject N>` 表示要复用的可见内容，如人物、服装、场景、道具、动作或风格，并注明来自哪些 Picture/Video、保留哪些特征。一份素材可以定义多个 Subject，一个 Subject 可以来自多个素材。
- `<Picture N>` 只有作为具体帧、构图或分镜规划锚点时独立定义。只提供身份/风格的图在 Subject 的来源里引用即可，不必重复定义。普通帧规划不是自动接入的严格帧约束。
- `<Video N>` 独立定义源视频编辑、续接或整体运镜/剪辑结构；仅提供人物和动作时在对应 Subject 的来源中引用。
- `<Audio N>` 表示实际复制或参考的声音信号；仅存在视频文件不自动启用其音轨。需要时注明与哪个视频共享来源，各类别独立编号。音色对应目标发声者时复用 `(Sx)`，不能另造说话者顺序。

素材标签按实际输入槽顺序，Subject 按本次定义顺序；角色身份参考不能附带锁定其原图姿态、机位或背景。只有用户锁定的属性才保留，所设计的新动作不等于身份保留程度降低。

多视图角色表或分镜表需要逐格引用时，为整张表独立定义 `<Picture N>`，说明格子标签、视图及用途，并在目标 Shot 指向具体格子；不能仅藏在 Subject 来源里而不定义帧规划职责。表内文字只承担格子标识，不自动成为成片字幕。多视图可以在一个图片槽内提供多个视角，但不能保证小格的身份细节或任意多镜头一致性；不要为节省槽位把无关素材压成难辨认的拼图。

## 六字段写法

字段顺序为 `subject_definitions`、`summary`、`retention_analysis`、`detailed_description`、`overall_soundscape`、`non_diegetic_music`，字段名后加冒号，字段间空行。

`summary` 用一段英文说明目标及引用关系，以真实任务类型开头：`keyframe completion`、`reference generation`、`video editing`、`video continuation`、`audio reuse`、`audio reference`，多项用 ` + ` 连接。只借运镜是 reference generation；真正改源视频才是 video editing。编辑时前缀后以 `The target video is an edited version of <Video 1>.` 指明实际源视频。只借音色是 audio reference，不是 audio reuse。

`retention_analysis` 对独立定义的标签逐行列使用位置、关系枚举和具体特征；仅作来源的 Picture/Video 不强加独立条目，此处不写说话者编号。

| 对象 | 固定枚举 |
| --- | --- |
| Subject / Picture / Video | fully_preserved、partially_preserved、attribute_transfer、weak_reference |
| Audio | fully_copy、partially_copy、reference、weak_reference |

fully_preserved 指完整保留该标签已定义的职责，不等于照抄整张素材；attribute_transfer 用于把特征迁移给另一可辨认主体。完整源音频成为唯一完整最终声轨才是 fully_copy；只取片段/声层、或加入其他声源用 partially_copy；仅借音色、节奏或质感用 reference。

`detailed_description` 先建立视觉风格、光色，再按本地 Shot 展开初始构图、主体出现位置、连续动作与反应、运镜、对白/声音、引用实际生效点及最终状态。正文必须足以制作，不缩成“参考图A人物走进房间”的摘要；不设硬字数配额，也不为凑细节新增剧情。

两个声音字段沿用共同规则，音频参考放到真实生效的声层。纯静音写两个 N/A，人物未发声不分配 S 编号。

## 一个完整格式示例

此示例假设已收到并核验两张动漫画面图：Picture 1 是女孩在车站的半身起始构图，Picture 2 是同一时刻同场景的面部近景；角色、衣着、光向和视线一致。8秒视频在4秒硬切至第二镜。图片按对应 Shot 绑定，不把 Picture 2 当作 Shot 1 的尾帧；实际节点不支持此绑定时报告冲突，交制片层确定分段方案。

```text
subject_definitions:
<Subject 1> is the girl visible in <Picture 1> and <Picture 2>, retaining the same anime facial proportions, hair, clothing and colors.
<Picture 1> is the first frame and composition anchor of [Shot 1].
<Picture 2> is the opening composition anchor of [Shot 2], showing the same girl and scene from the planned close-up viewpoint.

summary:
[keyframe completion] The target video begins from <Picture 1>, holds the girl's quiet pose, then cuts to the close-up established in <Picture 2> and holds her gaze.

retention_analysis:
<Subject 1> (appears in [Shot 1], [Shot 2]): fully_preserved - anime identity, facial proportions, hair and clothing remain consistent.
<Picture 1> ([Shot 1] first frame): fully_preserved - opening pose, subject placement, platform layout, lighting and linework.
<Picture 2> ([Shot 2] opening composition): fully_preserved - close-up viewpoint, gaze direction, lighting and character design.

detailed_description:
Keep the 2D anime linework, color design and lighting of the supplied scene images. [Shot 1] Begin from <Picture 1>. The girl holds her pose and gaze with her mouth closed. Rain continues in the established background while the camera remains locked. [Shot 2] At 00:04.000, the shot cuts directly to the close-up established in <Picture 2>. Preserve the girl's gaze and facial proportions. Hold the expression with her lips closed until the end. The entire video is silent.

overall_soundscape:
N/A

non_diegetic_music:
N/A
```

任务复杂时扩展真正发生的细节，不照抄示例篇幅或内容。逐项核对定义 → 保留分析 → 正文中的标签含义相同，当前输入均有来源，未提供的音视频不虚构。交付双语与状态说明遵守共同规则。
