# YuE2：Text to Music 提示词

面向 ComfyUI **Text to Music (YuE2)** 界面，把音乐方案转为可直接填写的 Style、Lyrics、mode、ABC_planning、max_duration。沿用声音制作的设计与保真约定；完整方案直接适配，创作空白列为缺口并交回设计层。

## 字段范围

下文适配 ComfyUI Text to Music (YuE2) 模板。`ABC_planning` 是模板控制，不是所有 YuE2 API 的共同参数。切换 API/CLI 时按其实际 schema 映射，不照搬界面字段。

## 界面与交付

填写以下五个主要输入：

| 输入 | 填写与选择 |
| --- | --- |
| **Style** | 音乐风格与表演描述，包含需要的语言、曲风、人声特征、速度、乐器与发展关系 |
| **Lyrics** | 要唱的文字与曲式标签 |
| **mode** | `full` 规划旋律与和弦，适合一般歌曲；`melody` 只规划旋律，让伴奏更自由 |
| **ABC_planning** | 开启：先生成可编辑的符号乐谱，再生成音频；关闭：直接根据 Style 与 Lyrics 生成，mode 不再决定规划方式 |
| **max_duration** | 秒数，表示歌长上限；可能提前结束，不能承诺填 120 就生成恰好两分钟 |

一般新歌曲可从 `mode=full`、`ABC_planning=true` 开始。时长上限映射上游已定时长需求，保留用户已给的设置；需要伴奏更自由时选 melody，需要直接生成时关闭规划，不把二者当音质高低档。

每首曲目分别给出可复制的 **Style**、**Lyrics**，再在块外列 **mode / ABC_planning / max_duration**。已有 BGM/歌曲编号继续使用。只有任务涉及视频配乐时，另写覆盖区间、对白留白、进退和尾音等后期备注；不把这些说明混入歌词。

## 编写 Style

依据上游已定的音乐表达与可听安排进行编码，不在转译时另作决定。可用下列顺序组织短段或逗号短语，按任务取舍，不机械填满：

`Language + Genre + Vocal Character + Tempo + Instruments + Musical Characteristics`

说明主导乐器如何承载旋律、节奏如何推进、人声怎样表演，以及段落间怎样变化。例如“主歌用疏落钢琴托住近距离人声，副歌加入鼓和贝斯”比只堆“感人、电影感、杰作”更明确。多首音乐应各有身份，不默认都用钢琴、慢拍或低动态。

语言与实际歌词一致；需要时用具体 BPM 或 slow、upbeat 等速度词。音乐指令放在 Style，不能另造独立 bpm、language、negative_prompt 字段。BPM、情绪、配器与发展均为生成引导，不是逐秒执行的时间线。

通常可交付英文 Style，歌词保留用户要演唱的语言；用户指定中文描述时遵从。不要将参考歌名当作已经听过的音频，描述已知且需要借鉴的音乐特征即可。

## 编写 Lyrics

用 `[Verse]`、`[Chorus]`、`[Bridge]`、`[Outro]` 等标签组织实际曲式；正文只放要演唱的文字。按乐句分行、按段落留空行，不把配器说明、导演指令、中文释义或设置夹进歌词。

歌词创作由设计层负责；转译只保留已定歌词与曲式，缺词时交回设计层，不自行创作。保留用户锁定文字；只要求曲风调整时不改词。演唱语言变更或换词需要适应原旋律时交回设计层处理，不为押韵、音节或乐句自行改词；双语参考不替换实际演唱正文。标签不保证固定段长，增加 max_duration 也不能代替完整的歌词结构。

## 示例：中文歌曲

以下假定设计层已交付曲式、逐字歌词、人声、84 BPM、配器发展和时长上限；仅展示字段映射，不从“雨夜告别”自行创作歌词或编配。没有进行音频验证。

**Style**

```text
Mandarin Chinese, bittersweet piano pop, warm female lead vocal with clear diction, 84 BPM. Sparse piano phrases support an intimate, restrained verse. Rounded bass and steady drums enter in the chorus, lifting the music toward quiet hope. Soft strings widen the final phrase while the vocal stays close and forward. A short piano-led ending with a natural decay.
```

**Lyrics**

```text
[Verse]
末班车掠过长街
你把话留在唇边
我数着窗上的雨
等一个迟来的明天

[Chorus]
如果灯还为我亮
让我再走近一点
别把没有说的话
交给散场的雨天

[Outro]
让我再走近一点
```

**设置**：mode `full`；ABC_planning **开启**；max_duration `120` 秒作为本例上限。短歌词可能提前结束；要写完整长歌，应先设计更多有意义的段落。

## 特殊请求才处理

- **纯音乐**：Style 明确器乐身份及无人声，Lyrics 不填演唱正文。单写 `[Instrumental]` 或“no vocals”不保证无人声，也不能把 `melody` 当作器乐模式。仅靠上述界面可给出尝试方案并注明需试听；严格无人声需求还需生成并检查 ABC、将 Vocal 音符转入 Ins 后再生成。用户未要求改工作流时，先交提示及试听要求。
- **已有谱、翻唱或器乐改编**：此顶层界面没有直接的乐谱/录音输入。先说明需要扩展工作流；参考录音通常先经 SheetSage2 转谱、检查后再作为 ABC 条件。保旋律且自由伴奏用无和弦谱与 melody，保和声用 full。没有实际素材或节点信息时不虚构连接，不承诺保留原歌手或原波形。
- **生成不符预期**：先看 Style 与 Lyrics 是否矛盾、词与曲式是否足够、规划开关与 mode 是否符合意图。短歌先区分自然结束与截断；有实际输出和错误信息后再排查运行问题，只有错误标识不能确定原因。

交付前核对：文本能直接填入对应栏；设置与创作意图一致；没有把时长上限、曲式标签或禁止词说成硬保证。未生成或未试听时，只报告文本校核，不报告音乐质量结论。
