# MiniMax H3 本地 ComfyUI 适配

将充分设计且所需画面参考已收到并核验的轻小说动漫方案写成 H3-Base 可读的英文视听提示，默认附等义中文参考。先遵守 [画面参考规则](/skill/media-design/references/production-and-handoffs.md#画面参考规则)；缺图列明上游资产缺口；已有充分图片设计可转到图片适配资料交付图片提示及回传要求，不编写视频提示草案。设计不足交回设计层补全；明确保真时不改剧情、镜头、时长、准确文本或素材职责。只交付文本。

## 格式与工作流边界

使用下文三字段、帧对齐句、镜头时间与对白标签。

H3 另支持 T2VA、L2VA；本项目先图后视频路线不因模型支持它们而自动改变。该限制属于 Qings 制作约定，非 H3 模型限制。

## 适合的任务与提示方法

把画面、运镜、动作、对白与同步声放在同一时间线，按素材职责选择模式。写清每镜开始看见什么、发生什么变化、声音在何时出现、最后停在哪里，再套下文格式。

| 当前任务 | 更有效的描述重点 | 容易失效的写法 |
| --- | --- | --- |
| I2VA 首帧动画 | 从图中实际姿态和空间关系起步，写动作启动、发展和结果 | 开场立刻换服装/场景，或只重复静态图 |
| FL2VA 到达尾帧 | 写可见的中间状态，逐步到达尾帧；首尾插值通常优先单镜 | 只列起点终点，让模型猜转折；未经授权删掉锁定切镜 |
| Ref2VA 已定画面及辅助参考 | 定义每镜首帧/关键画面职责，辅助身份、动作或音色的作用范围 | 只上传角色图再用文字设计场景，或把普通参考当成强制帧约束 |
| 对白与声画同步 | 给发声者稳定 ID，逐字台词附语言标签，声音与动作同镜组织 | 把对白放进环境声字段，或用景物描述代替发声时机 |

H3 主时间线用连续的可见状态表达已定动作，例如上游已定握杯、提杯、停杯时，连写“手指握住杯柄，杯底离开桌面，杯子停在胸前”。只有“她很犹豫”时不能自行补伸手、停顿或收回，交回设计层确定。分开写画框移动与角色作画。保留已定的静止、局部作画、变形与恢复点，不给止画擅加眨眼、风或背景漂移。作画拍数留在块外，提示内表达哪些姿势保持、哪段加快、何时停稳，保留原定切镜；多个运镜指令冲突时指出冲突，不自行选择。

蓝图中的重要语气和小动作保留进对应镜头：说话对象、语速/音量/重音/气息、停顿时机，以及目线、手别、接触和动作停止点。声音/表演说明位于 `<d>` 外，里面只放语言与准确台词，不能为表现迟疑改词或加省略号；人物理解用来支持这些决定，不直接写成模型看不见的长心理报告。需要后期配音时把同样的表演交接保留在块外制作备注，不能承诺视频模型准确执行所有声音细节。

先按动作、台词、停顿和反应判断时间是否够用，不设镜头数配额。关键帧差异过大、长对白挤占反应或短时多次换场时，向设计层报告拆分或简化的选项，不擅自删台词或加速。

默认 ComfyUI 单条件工作流优先描述需要发生的结果，例如闭唇、空白招牌、固定机位；不要堆“no speech/no text”等负面词，也不假设存在未提供的负面条件输入槽。静音须明确两个声场字段并查看实际音轨；文字约束不能替代轨道静音处理。稳定参考和明确时序可以减少歧义，不能代替生成后的身份、接触、口型与声音检查。

## 按素材职责选模式

| 模式 | 输入职责 | 文本结构 | 基础权重族 |
| --- | --- | --- | --- |
| I2VA | 一张图严格作为首帧 | 首帧对齐句 + 三字段 | FL2VA |
| FL2VA | 两张图分别作为首尾帧 | 首尾帧对齐句 + 三字段 | FL2VA |
| Ref2VA | 已制作的首帧及对应镜头画面参考，按需附辅助参考 | [六字段规范](minimax-h3-reference.md) | Ref2VA |

角色图用于制作镜头画面，不能替代首帧。给出模式理由和所需权重族；权重/节点无法承接已定图片时列出绑定或拆分条件。未知安装版本可以保留平台无关输入计划，不能声称未知节点已绑定。

H3 基础范围为 4–15 秒。FL2VA 族接受 0–2 张关键帧；Ref2VA 参考上限为 9 张图、3 段视频、3 段音频，混合不超过 12 个文件；单段音视频 2–15 秒，视频和音频各自总长不超过 15 秒。实际节点/工作流可能更窄，以实际连接与限制核对，不擅自删素材或改时长。

## 素材、时间和连续性

保留项目 Scene / Shot / Video 编号，每次生成内部从 `[Shot 1]` 重新编号。项目绝对时间转成本片段时间只减一次偏移，切点严格递增且小于有效时长，最后一镜保有正时长。

**时长核算**：区分设计片长、节点有效时长和交付剪辑长度。只有确认原生 ComfyUI H3 节点采用 24 fps、`17k+5` 帧网格时，才把输入的 `length` 向上对齐到首个合法帧数，再除以 24。例如 8 秒正好 192 帧，10 秒请求 240 帧会到 243 帧，实际 10.125 秒。对齐句按有效时长填写，切点保留毫秒。若剪去余量会丢掉锁定的尾帧、对白或动作，先报冲突交制片判断，不自动延长、截断或变速。其他节点按实际帧数与输出帧率核对，未知时标待确认。

当前输入的 Picture / Video / Audio 各自按实际连接顺序从 1 编号，不沿用项目 Video 编号。历史视频提取的帧是 Picture，不是未上传的 `<Video 1>`。列素材 ID、来源、用途、输入顺序和状态；待制作、待前序生成和待提取素材列为生产依赖，所需画面尚未实收核验时，只交图片制作提示或选帧条件，不交视频执行块。未收到媒体不编造外观或听辨结果。

沿用蓝图每个 Video 的首帧、新增重要画面、角色/环境依据和历史帧需求；设计或素材职责不足时交回 [制片与交接](/skill/media-design/references/production-and-handoffs.md)，不在转译层补分镜、决定运动量或编组。资产表放在提示块外，实际输入的引用才进入模型标签。单图起始画面走 I2VA；确需到达已定尾帧时用 FL2VA；多个镜头画面按 Ref2VA 的 Picture 职责逐镜绑定，辅助身份/环境参考不能取代画面图。不假设单图模式有额外槽位，也不把普通帧参考说成节点强制首帧；要求严格起始帧但节点无法实现时列明冲突，将拆分或更换绑定的选项交设计层确认。切镜后的图片不机械放进前镜尾帧槽，平台不支持其绑定时退回制片层调整，不擅自拆成独立生成。较早历史帧裁切接点和声音衔接留在后期备注。

跨片段保持角色、服装、道具、站位、光向、动作阶段与声音关系；切回旧场景引用正确来源，不能机械用紧邻片段的尾帧。换机位后旧帧可能仅是身份/场景参考，不再适合作严格首帧。

## 基础三字段与对齐句

I2VA / FL2VA 第一行分别如下，之后空一行。替换 N 为本地末镜编号，S.SS 为有效时长并保留两位小数；这些是填写模板，不保留占位符。

I2VA：
```text
For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.
```

FL2VA：
```text
How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot N) aligns with the S.SS-second mark of the target video.
```

三字段顺序固定，字段间空行：
```text
integrated_multimodal_description: [Shot 1] [Style and opening composition; subjects, action, camera, dialogue and synchronized diegetic sound in playback order; final observable state.]

overall_soundscape: [Ambient sound, physical action sounds and non-verbal human sounds; N/A for complete silence.]

non_diegetic_music: [Audience-only score; N/A when absent.]
```

I2VA 从首帧状态发展；FL2VA 写两帧间必要的可见动作路径与逐渐收敛，通常单镜更直接。已锁定切镜保留为制作决定，按对应图片与真实绑定处理，不用首尾插值偷换剪辑关系。不要只重复两张静态图，也不在基于参考的模式里臆造未见身份细节。

## 各模式共用的镜头和声音规则

首镜 `[Shot 1]` 无起始时间；后续写 `[Shot 2] At 00:03.500, the camera cuts to...`，替换为实际切点。第一镜开头建立画风和构图；各镜写可观察的主体位置、动作变化、运镜、声音和结束状态，不写成剧情摘要。

运镜写成自然英文动作，按需注明幅度、速度和结束构图。区分 zoom 的焦距变化与 push/pull 的机位位移，pan 的水平摇摄与 truck 的水平平移，tilt 的上下摇摄与 pedestal 的整机升降。固定镜头不擅增环绕、推拉或转场。

只给实际说话、演唱或画外发声者分配 `(S1)`、`(S2)`，按本 Video 首次发声顺序编号，跨镜保持。已编号者同步群声可用 `(S1,S2)`。首次发声时用已定的画内/画外位置、声线、语速或口音识别发声者。把说话动作与可见事件关联，避免仅凭时间指认人物。身份、动作、语气、口音放在 `<d>` 外，内只放语言与逐字文本，例如 `<d>[Chinese] 别回头。</d>`。画面文字用英文双引号包住原文，锁定字词与标点不改写。

画外音使用 `says in an off-screen voiceover`，每个对白块后说明对应画面人物闭唇。独立旁白不虚构对应人物。只有设计明确要求片尾截断才在截断处用 `<cutoff>`。音色参考不复制源台词。

**同一句跨切镜**：前段末尾与后段开头各放一次 `<scenetrans>`，两段都标明语言和同一说话者，并写明声音连续。不同句子正常换镜无需此标记。以下只示范已核验两镜、在 3.5 秒切至女孩近景、轻声说“如果那一天我没有离开呢？”的对白片段，省略完整模式字段：

```text
[Shot 1] The girl (S1) says softly, <d>[Chinese] 如果那一天<scenetrans></d>
[Shot 2] At 00:03.500, the camera cuts to a close-up of her face. The girl's voice (S1) continues seamlessly across the cut, <d>[Chinese] <scenetrans>我没有离开呢？</d>
```

复核时去掉标签，拼回原句逐字比对。声音按可听位置分层：

- 主时间线承载对白、演唱、画内音乐、动作同步声及其时机，包括人物听得到的收音机或手机音乐。
- `overall_soundscape` 通常用 1–4 句英文连成一段概述环境、物理声和非语言人声，不重复对白、歌曲和画内音乐。只有明确全片静音才写 N/A。
- `non_diegetic_music` 通常用 1–3 句英文写观众独享配乐的乐器、节奏、密度和动态，无配乐写 N/A。不放作曲参数或戏剧意图。后期 ACE-Step 铺乐时，H3 此字段可为 N/A，Cue 覆盖写在块外。

## 原创填写示例

**I2VA**：假设已收到并核验 IMG-001，二维日式动漫的车站半身画面，女孩双手握折好的伞，站台与雨景已固定。已定单镜 8 秒，固定机位。女孩闭唇不语，短暂停顿后手指轻握紧伞柄并保持，其他姿态和视线不变。雨势和雨声稳定，握紧时伞布轻响一次，无配乐。

```text
For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.

integrated_multimodal_description: [Shot 1] Preserve the 2D anime character design, linework, colors and platform composition established in <Picture 1>. The girl keeps her pose and gaze. After a brief held pause, her fingers gently tighten around the folded umbrella handle, then hold. Her face and body remain steady. The camera stays locked. Rain continues in the background at a stable intensity. She remains silent, with her lips closed. The shot ends on the held pose.

overall_soundscape: Steady rain outside the platform roof and one soft rustle of umbrella fabric as her fingers tighten.

non_diegetic_music: N/A
```

**FL2VA**：假设已核验首尾两张二维动漫近景，图1为右手握住桌上杯柄，图2为同一只手把杯子举到胸前。已定有效时长 8 秒，固定单镜，握稳后竖直提杯、接近胸前时减速，末帧刚好停稳。杯口水平，全片静音。

```text
How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the 8.00-second mark of the target video.

integrated_multimodal_description: [Shot 1] In the locked 2D anime close-up of Picture 1, the right hand holds the handle of the cup on the table. The grip settles. The base clears the tabletop as the hand lifts the cup vertically, keeping the rim level. The lift slows near chest height and comes to rest in the exact position of Picture 2 at the end of the shot. The entire clip is silent.

overall_soundscape: N/A

non_diegetic_music: N/A
```

局部修订时只改实际偏差所在的动作、运镜、引用职责或声层，保留已接受的镜头和准确台词。若成片出现额外语音，先检查主时间线是否暗示发声、发声者标签及两个声场字段是否完整；不能只在结尾加一长串禁止词。没有收到生成结果时只能作文本检查。

## 交付与校核

逐 Video 给出时长/画幅、模式与所需权重族、项目镜头到本地 Shot 的映射、素材依赖；英文执行块后附等义中文参考。中文仅翻译自然语言，固定对齐句、字段、任务类型、枚举、标签、时间戳、语言标签、N/A 和准确原文保持一致。每块独立完整，不留 N、S.SS、示意省略号或“同上”。用户仅要英文时省略中文。

核对设计保真、有效时间线、引用可达、素材职责、声音分层和双语一致；格式问题自行修正，创意/素材/时长冲突只影响相关片段。缺少所需画面时返回图片准备，不交视频提示；仅时长或节点设置未确认时可保留待确认说明，不声称已验证运行。对输出效果的身份漂移、动作接触、口型与声音仍需实际查看/试听。
