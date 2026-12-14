# ACE-Step 1.5 动漫与轻小说器乐转译

把已定的动画配乐、轻小说印象曲等器乐方案转为本地 ACE-Step 1.5 输入，只适配表达、字段和已知节点。

## 输入验收与保真

提取 BGM 编号、用途、覆盖时长、音乐方向、主题/纹理、音色与发展、进退和结尾；已有画面时保留项目时间与曲内时间的关系。充分设计不必包含所有乐理字段，但不能只有“悲伤、史诗”等标签而无可听方案。

普通提示词任务的设计空白交回设计层先补；仅保真转译时列出关键缺口，不自行改变动机、曲风、结构、时长、循环或人声要求。参考曲只在收到真实音频时才可说明听辨结果；仅有名称或文字说明时提取已知属性，不声称复现原曲。

## ComfyUI 优先，按实际节点绑定

| 实际目标 | 文本输入 | 元数据与参数 |
| --- | --- | --- |
| ComfyUI 的 TextEncodeAceStepAudio1.5 | `tags` 与 `lyrics` 独立输入 | 使用该节点的实际字段与枚举 |
| ACE-Step API或其他封装 | 常见为 `caption`、`lyrics` | 按提供的接口规范映射，不能照搬 ComfyUI 字段 |
| 只指定 ACE-Step 1.5，未提供封装 | 先交付英文音乐描述与纯音乐标记 | 标明工作流映射未核实，不编造节点 JSON 或接口设置 |

本包面向本地 ComfyUI，先采用 `tags` / `lyrics` 分开的交付；只知道 ComfyUI 而不知道版本时，明确以下绑定以原生 1.5 节点为条件，不能声称核查过用户安装。用户指定其他封装时才切换映射。`cfg_scale` 等文本/音频码侧设置与后续扩散采样器参数分开，不把两者的 CFG 或随机种子混为一谈。未提供工作流不猜权重、显存、采样器、端口或路径。

## ACE-Step Caption 对应 ComfyUI Tags

ACE-Step 1.5 的 Caption 描述总体声音属性，Lyrics 承载曲式与时间发展。将已定风格、音色、奏法、质感与制作空间写入 Caption；在原生 ComfyUI 节点中对应 `tags`。可用完整短段或逗号短语，不把 `tags` 误解为只能填写枚举标签。段落发展用 Lyrics 的简短结构标签配合，不把视频 Shot 时间戳当作 ACE-Step 逐秒控制语法。

按上游信息选择最能区分这首曲子的维度。先交代器乐身份、曲风和情绪，再把主奏与伴奏各自的奏法、音色和空间讲清。已有年代、录音质感、律动或收尾要求时一并保留，例如 `muted strings` 表达弱音弦乐，`dry, close-miked piano` 表达近距离收音、混响少的钢琴。只有“空灵”时不自选配器。

可写 `instrumental soundtrack, no vocals or spoken words`，需要明确排除合唱、哼唱或人声采样时再写具体约束。重复禁用词不能保证无人声。节奏、调性、时长与参数保持一致，特殊调式意图写入描述，不伪造节点枚举。

**处理混合风格**：上游已定为同时融合时，分别说明谁承载旋律、谁提供律动。已定为先后变化时，说清进入、叠加、退出和接替，避免只并列风格名。例如动画追逐段已定“克制的室内弦乐开场，电子脉冲在下方渐入，弦乐退去，电子节奏接管”，可写：

```text
Restrained chamber strings open this anime chase cue. An electronic pulse gradually enters beneath them. The strings recede as the electronic rhythm takes over.
```

转换顺序未定时不擅自安排。精确事件击点另留后期说明。封装若启用自动扩写，检查改写后是否改变配器、进入次序或元数据。

## Lyrics 与结构引导

器乐的 Lyrics 默认只填 `[Instrumental]`。实际封装支持且需要引导发展时，按已定曲式加简短英文方括号标签。每段只突出最重要的变化，避免说明过长被唱出。复杂和声、音色与制作空间留在 Tags。逐段对照 Tags 的乐器、能量与收尾，不能互相冲突。标签为软引导，不写秒数，不在标签外加入歌词、对白、环境音或拟声词。

### 完整器乐示例

假设 BGM-03 是动画片尾过场配乐，已定 48 秒、92 BPM、G 大调、4/4 拍。开头拨奏大提琴独奏，中段单簧管在拨奏上接入主旋律，结尾大提琴退出，单簧管独自延长末音并自然衰减。无人声。以下为原生节点输入，段落名和配器只适用于本例。

**Tags**

```text
Instrumental chamber score for an anime closing sequence, no vocals or spoken words. Solo pizzicato cello opens the piece. A clarinet enters with the main melody over the continuing plucked cello. The cello drops out, leaving the clarinet alone to sustain the final note and let it decay naturally.
```

**Lyrics**

```text
[Instrumental]

[Intro - pizzicato cello]

[Instrumental - clarinet enters]

[Outro - clarinet alone]
```

块外设置为 `duration=48`、`EmptyAceStep1.5LatentAudio.seconds=48`、`bpm=92`、`keyscale="G major"`、`timesignature="4"`、`language="unknown"`。

## ComfyUI 参数适配

仅确认使用 TextEncodeAceStepAudio1.5 时适用以下约定，以用户节点版本为准：

- `duration` 为秒数，与 `EmptyAceStep1.5LatentAudio.seconds` 的目标时长一致；上游已定尾音余量时两处同步映射并标明剪辑长度；不能自行延长设计时长。节点输入框上限不是模型可靠生成时长。`bpm` 按已设计律动，`timesignature` 使用节点提供的 `2` / `3` / `4` / `6` 选项，分别对应 2/4、3/4、4/4、6/8。
- `keyscale` 使用实际枚举的根音加 `major` / `minor`，如 `D minor`。近似选择会损害核心调式时列出取舍，不能静默改写音乐。
- 纯音乐的 `language` 使用 `unknown`；不要对其他封装强加同名字段。
- `seed` 保留用户值；没有时沿用工作流默认。跨版本、设备、权重或工作流不保证相同音频。
- `generate_audio_codes`：文字生成按节点默认启用；实际接入音频参考时关闭，并核对参考 latent 的连接。仅提到参考曲名、或计划以后生成音频，不构成参考输入。
- 纯音乐通过 Tags 的器乐描述与 Lyrics 的 `[Instrumental]` 表达，参数使用本节列出的实际节点字段。未要求调参时沿用工作流默认；排查实际问题时结合节点/权重区分文本侧采样与音频扩散设置。

其他接口的纯音乐开关、自动元数据和时长范围按实际接口配置处理。最终输入受用户工作流的限制；未知配置不阻塞可独立完成的提示词文本。

实际参考 latent 可能同时带入旋律、节奏和结构；写“只参考音色”不能保证运行时隔离这些信息。保留用户要求的参考职责，说明需试听判断的偏差；只有实际工作流提供相应控制时才建议调整参考影响，不编造“音色专用”开关。

## 交付与校核

按 BGM 编号交付英文描述、Lyrics/Structure 和适用参数，分别放独立可复制块。ComfyUI 描述块标为 Tags，其他目标按实际字段命名；无封装时标为音乐描述。简述与蓝图对应的音乐意图及必要制作备注，不固定附加两个备选方案。

有视频上下文时另附覆盖 Scene / Shot / Video、项目/曲内时间、进退、对白留白、关键击点、循环和尾音处理。一个 Cue 可跨多个生成片段，按实际总覆盖时长组织，不按 Video 重启。后期统一铺乐、H3 原生配乐与真实音频参考职责分别记录。H3 原生配乐只接收可听描述，不接受此处的参数/结构标签。

核对描述、结构、参数与蓝图是否一致，是否混入人声或音效，素材是否真的提供，时间与字段是否属于正确工作流。实际音频的纯音乐程度、循环、击点与对白适配仍需生成后试听/剪辑，不能声称已验证。
