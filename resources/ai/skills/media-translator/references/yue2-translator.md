# YuE2：轻小说印象曲与动画歌曲转译

面向 ComfyUI **Text to Music (YuE2)** 界面，把轻小说印象曲、动画主题曲、角色歌等方案转为可直接填写的 Style、Lyrics、mode、ABC_planning、max_duration。沿用声音制作的设计与保真约定；完整方案直接适配，创作空白列为缺口并交回设计层。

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

说明主导乐器如何承载旋律、节奏如何推进、人声怎样表演，以及段落间怎样变化。例如“主歌用疏落钢琴托住近距离人声，副歌加入鼓和贝斯”比只堆“感人、神曲、杰作”更明确。多首音乐应各有身份，不默认都用钢琴、慢拍或低动态。

语言与实际歌词一致；需要时用具体 BPM 或 slow、upbeat 等速度词。音乐指令放在 Style，不能另造独立 bpm、language、negative_prompt 字段。BPM、情绪、配器与发展均为生成引导，不是逐秒执行的时间线。

通常可交付英文 Style，歌词保留用户要演唱的语言；用户指定中文描述时遵从。不要将参考歌名当作已经听过的音频，描述已知且需要借鉴的音乐特征即可。

## 编写 Lyrics

用 `[Verse]`、`[Chorus]`、`[Bridge]`、`[Outro]` 等标签组织实际曲式；正文只放要演唱的文字。按乐句分行、按段落留空行，不把配器说明、导演指令、中文释义或设置夹进歌词。

歌词创作由设计层负责。缺词时交回设计层，不自行创作。仅调整曲风时保留逐字歌词与曲式，双语参考不替换实际演唱正文。标签不保证固定段长，增加 max_duration 也不能代替完整的歌词结构。

**已有旋律的换词检查**：有可核对的谱或演唱参考时，逐乐句比较音节与音符分配、重音落点、长音能否落在可延展的元音上、换气位置和乐句边界。指出具体段落及冲突，交回设计层决定换词或改旋律。只有歌词时不声称已验证可唱性。

**换曲风与保旋律分开处理**：例如用户要把已定歌曲改为木吉他伴奏，同时逐音保留旋律。Style 可交付新的配器描述，Lyrics 保留原文。仅选择 `melody` 仍会规划旋律，要锁定原旋律须把经核对的谱接入支持 ABC 输入的工作流。

## 示例：中文歌曲

以下假定上游已定轻小说印象曲，普通话女声，咬字清晰、温暖贴近，苦甜交织的钢琴流行曲。84 BPM，主歌克制、钢琴疏落，副歌加入圆润贝斯与稳定鼓点，转向微弱希望。末句轻弦乐铺开，人声仍靠前，钢琴短尾自然衰减。下列词句、曲式及 120 秒上限均已确认。

**Style**

```text
Light novel image song in Mandarin Chinese, bittersweet piano pop, warm female lead vocal with clear diction, 84 BPM. Sparse piano phrases support an intimate, restrained verse. Rounded bass and steady drums enter in the chorus, lifting the music toward quiet hope. Soft strings widen the final phrase while the vocal stays close and forward. A short piano-led ending with a natural decay.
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

- **纯音乐**：Style 明确器乐身份及无人声，Lyrics 不填演唱正文。单写 `[Instrumental]` 或“no vocals”不保证无人声，`melody` 也不代表器乐。当前界面可给尝试方案并注明需试听。严格无人声需用支持检查和修改 ABC 的流程，将 Vocal 音符移到 Ins 后再生成。采用单旋律 Ins 的转换工具时，重叠处可能舍弃原 Ins 音符。若要求两声部都保留，应标出冲突，不自行缩编。
- **已有谱、翻唱或器乐改编**：此顶层界面没有直接的乐谱/录音输入。先说明需要扩展工作流；参考录音通常先经 SheetSage2 转谱、检查后再作为 ABC 条件。保旋律且自由伴奏用无和弦谱与 melody，保和声用 full。没有实际素材或节点信息时不虚构连接，不承诺保留原歌手或原波形。

## 长歌与截断排查

原生 ComfyUI 的音乐生成预算按请求上限每秒约 25 个语义 token 估算，Style、Lyrics 和 ABC 也占用上下文。先查实际结束位置、规划结果和日志，不凭短于上限就判定失败。

| 证据 | 判断与处理 |
| --- | --- |
| 已唱完，模型正常结束 | 核对曲式和尾音。若需要延长创作，交回设计层 |
| `semantic reached its token budget`，没有上下文缩减 | 音乐在结束标记前耗尽预算。核对是否允许提高 `max_duration`，不擅改锁定上限 |
| `music budget reduced` 或 `prompt leaves no room for music` | 上下文不足。优先精简重复的 Style，保留歌词、曲式和锁定乐谱。仍不足时列出冲突，单纯加时长无效 |
| `abc reached its token budget` | 先查乐谱末段是否缺失。仅在扩展节点确有 `max_abc_tokens` 时考虑调整，再检查留给音乐的预算 |

无日志或生成结果时，只列待核对项。

交付前核对：文本能直接填入对应栏；设置与创作意图一致；没有把时长上限、曲式标签或禁止词说成硬保证。未生成或未试听时，只报告文本校核，不报告音乐质量结论。
