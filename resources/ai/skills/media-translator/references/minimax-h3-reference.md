# H3 Ref2VA 六字段适配

用于已有镜头画面参考的多模态任务及已确认的 Ref2VA 扩展工作流；先按 [画面参考规则](/skill/media-design/references/production-and-handoffs.md#画面参考规则) 实收核验所需首帧和新增画面图，不接受仅角色身份图加文字场景的生产路线。先遵守 [H3 共同规则](minimax-h3-translator.md) 的时间线、说话者、声音、素材状态与 ComfyUI 绑定边界；此处只补六字段差异。不加基础模式的对齐首行。

本资料只补 Ref2VA 的标签、字段与引用保留关系。首帧就绪属于 Qings 制作要求，不是六字段语法要求。

## 标签与职责

`subject_definitions` 每行定义需要独立追踪的引用：

- `<Subject N>` 表示要复用的可见内容，如人物、服装、场景、道具、动作或风格，并注明来自哪些 Picture/Video、保留哪些特征。一份素材可以定义多个 Subject，一个 Subject 可以来自多个素材。
- `<Picture N>` 只有作为具体帧、构图或分镜规划锚点时独立定义。只提供身份/风格的图在 Subject 的来源里引用即可，不必重复定义。普通帧规划不是自动接入的严格帧约束。
- `<Video N>` 独立定义源视频编辑、续接或整体运镜/剪辑结构；仅提供人物和动作时在对应 Subject 的来源中引用。
- `<Audio N>` 表示实际复制或参考的声音信号；仅存在视频文件不自动启用其音轨。需要时注明与哪个视频共享来源，各类别独立编号。音色对应目标发声者时复用 `(Sx)`，不能另造说话者顺序。

素材按实际输入槽编号，Subject 按本次定义顺序编号。身份参考只保留已锁定的特征，不能附带锁定原图姿态、机位或背景。新动作本身不降低身份保留程度。

**ComfyUI 原生 Ref2VA 绑定**（仅适用相应节点）：

- `ref_image_0` 对应 `<Picture 1>`。图片、视频分别计数。要用视频声音，须将音轨接到与 `ref_video_N` 同后缀的 `ref_video_audio_N`。先按视频顺序给实际接入的配套音轨编号，再排独立 `ref_audio_N`，不按上传先后猜测。
- 例如两段视频仅第二段接入原声，另有独立人声音色。第二段原声是 `<Audio 1>`，独立音色是 `<Audio 2>`。若移除原声，重新核对定义、保留分析、镜头和声音字段中的全部音频引用。
- 参考视频按 24 fps 读取，超出生成帧数的画面会裁短，配套音轨不会同步裁短。核对帧率和所需事件是否仍在可用区间，声画截取范围不匹配时列为素材处理需求。

多视图角色表或分镜表需要逐格引用时，为整张表独立定义 `<Picture N>`，说明格子标签、视图及用途，并在目标 Shot 指向具体格子；不能仅藏在 Subject 来源里而不定义帧规划职责。表内文字只承担格子标识，不自动成为成片字幕。多视图可以在一个图片槽内提供多个视角，但不能保证小格的身份细节或任意多镜头一致性；不要为节省槽位把无关素材压成难辨认的拼图。

## 六字段写法

字段顺序为 `subject_definitions`、`summary`、`retention_analysis`、`detailed_description`、`overall_soundscape`、`non_diegetic_music`，字段名后加冒号，字段间空行。

`summary` 用一段英文说明目标及引用关系，以真实任务类型开头：`keyframe completion`、`reference generation`、`video editing`、`video continuation`、`audio reuse`、`audio reference`，多项用 ` + ` 连接。只借运镜是 reference generation；真正改源视频才是 video editing。编辑时前缀后以 `The target video is an edited version of <Video 1>.` 指明实际源视频。只借音色是 audio reference，不是 audio reuse。

`summary` 的任务类型放在同一对方括号内。只引用已定义的标签，点明主角、镜头变化及主要素材分工。改源视频且保留原声时同时标 `video editing + audio reuse`，仅延续听感用 `audio reference`。

`retention_analysis` 对独立定义的标签逐行列使用位置、关系枚举和具体特征。仅作来源的 Picture/Video 不强加独立条目。这里不写说话者编号、台词或歌词。

| 对象 | 固定枚举 |
| --- | --- |
| Subject / Picture / Video | fully_preserved、partially_preserved、attribute_transfer、weak_reference |
| Audio | fully_copy、partially_copy、reference、weak_reference |

fully_preserved 指完整保留该标签已定义的职责，不等于照抄整张素材；attribute_transfer 用于把特征迁移给另一可辨认主体。完整源音频成为唯一完整最终声轨才是 fully_copy；只取片段/声层、或加入其他声源用 partially_copy；仅借音色、节奏或质感用 reference。

`detailed_description` 在 `[Shot 1]` 前用一两句英文建立视觉风格与光色。重要主体首次清晰出现时写出 `<Subject N>`、当镜可见的识别特征、位置和动作，后续镜头沿用标签。具体帧、源视频和音频在实际生效处分别指明，不能只在定义表中出现。按镜头信息量展开动作过程、反应、运镜、声音和结束状态。一般生成任务可参考 350–500 个英文单词，优先保留完整的声画时间线。编辑任务按源片复杂度取舍，不为凑篇幅新增细节。

- 已定义角色发声时同时写 `<Subject N> (Sx)`，画外发声保留两者并注明画外。无对应主体的旁白用稳定声音描述和 `(Sx)`。只在复用的整轨或配乐中出现的歌词提示点，引用 `<Audio N>`，不为它虚构现场歌手。
- 复用或重演已收到的源语音时，保留原语言与原词，确实听不清的片段标 `[unclear]` 待核。仅借音色时使用目标台词。作者锁定的标点原样保留，若与接口转写约定冲突则列明。
- 两个声音字段沿用共同规则。复制或参考的环境、音效写入 `overall_soundscape`，观众配乐写入 `non_diegetic_music`。同一音频承担两层时分别说明。纯静音写两个 N/A，人物未发声不分配 S 编号。

## 一个完整格式示例

假设下列素材均已实收核验，按列出顺序接入。已定 8 秒二维动漫，雨天站台的冷色漫射光，4 秒硬切，两镜固定。首镜中景，画左短发深蓝外套女孩双手握合伞，望向右侧灰衣男孩。她轻声问“明天见？”，随后闭唇。第二镜男孩近景，朝画左看，点一次头后低声答“明天见。”，闭唇保持至结束。全程只有雨声和对白，无配乐。

- `IMG-01` → Picture 1，双人首帧。 `IMG-02` → Picture 2，第二镜开场近景。两图提供上述人物、光色与构图，不把第二张接作第一镜尾帧。
- 独立音频按男孩、女孩顺序连接，`VO-02` → Audio 1，`VO-01` → Audio 2。只借音色。女孩先说话，因此是 S1。以下用短例展示全部字段与编号关系。

```text
subject_definitions:
<Subject 1> is the short-haired girl in the dark-blue coat from <Picture 1>.
<Subject 2> is the boy in gray from <Picture 1> and <Picture 2>.
<Picture 1> establishes the first frame of [Shot 1], a medium two-shot on the platform.
<Picture 2> establishes the opening close-up of [Shot 2].
<Audio 1> provides the voice timbre of <Subject 2> (S2).
<Audio 2> provides the voice timbre of <Subject 1> (S1).

summary:
[keyframe completion + audio reference] Beginning from <Picture 1>, <Subject 1> asks <Subject 2> a question. Cut to <Picture 2> for his reply. Use <Audio 2> for her voice and <Audio 1> for his.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - short hair, dark-blue coat and facial features.
<Subject 2> (appears in [Shot 1], [Shot 2]): fully_preserved - facial features and gray clothing.
<Picture 1> ([Shot 1] first frame): fully_preserved - medium framing, positions, umbrella and station setting.
<Picture 2> ([Shot 2] opening frame): fully_preserved - close-up framing, gaze and lighting.
<Audio 1>: reference - the boy's voice timbre only.
<Audio 2>: reference - the girl's voice timbre only.

detailed_description:
Keep the 2D anime style and cool, diffuse light of the rainy station platform.
[Shot 1] Begin from <Picture 1> in a locked medium two-shot. On the left, <Subject 1>, the short-haired girl in the dark-blue coat, holds the folded umbrella in both hands. She looks toward <Subject 2>, the boy in gray on the right. <Subject 1> (S1) asks softly in the voice timbre referenced from <Audio 2>, <d>[Chinese] 明天见？</d> She closes her lips.
[Shot 2] At 00:04.000, the camera cuts to the locked close-up established in <Picture 2>. <Subject 2> looks screen left and nods once. Then <Subject 2> (S2) replies quietly in the voice timbre referenced from <Audio 1>, <d>[Chinese] 明天见。</d> He closes his lips and holds this pose until the end.

overall_soundscape:
Steady rain continues across the cut beneath the voices.

non_diegetic_music:
N/A
```

任务复杂时扩展真正发生的细节，不照抄示例篇幅或内容。逐项核对定义 → 保留分析 → 正文中的标签含义相同，当前输入均有来源，未提供的音视频不虚构。交付双语与状态说明遵守共同规则。
