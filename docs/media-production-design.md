# 视听设计和模型转译

## 交付边界

两套 Skill 共同服务日式二维动画、轻小说插画、配套漫画和作品音乐。设计层按阅读位置和制作用途选择画法与演出，转译层保留已定的视觉和听觉特征。示例中的配色、构图、运镜和配器只属于对应作品。

| 入口 | 输入与输出 |
| --- | --- |
| `resources/ai/skills/media-design/SKILL.md` | 根据故事、人物和制作范围形成图片、分镜、音乐与制作交接。交付已定画面、表演动作、时序、准确文本和素材职责 |
| `resources/ai/skills/media-translator/SKILL.md` | 接收已定方案、目标模型、稳定素材编号及实际输入顺序，交付目标模型的文本输入块及设置说明 |

设计入口按任务读取 `media-design/references/`。轻小说封面、卷首彩插、黑白内页和漫画分格分别核对版面与读图顺序。角色设定和场景美术提供跨图复用的造型与光色依据。动画分镜负责画面布局、关键姿势、对白和声音时机。音乐可独立设计，也可按片段交接主题、变奏与进退点。系统交付文本，方案、实际素材检查与成品验收分别报告。

## 完整视频工程

1. 主会话确定范围、剧情证据、版本和作者确认的方向，按需开展改编、分镜与制作组织。委派独立阶段时，在任务中交接已定结果与对应 Skill 资料的完整虚拟路径。
2. `production-and-handoffs.md` 定义生成编组、首帧与参考图职责、素材门禁及交接。先确认静态视觉依赖和实际就绪状态，依赖缺失的片段给出图片制作规格，独立就绪的片段可继续。
3. 转译按导演与制片确认的镜头、时长、素材职责与输入绑定形成独立可复制的文本。实际介质能力与设计冲突时将冲突交回责任层决定。

局部修订从受影响的设计或转译资料开始。委派沿用一次性只读子会话。 [Agent 装配](agent-architecture.md)

完整工程交接前，单独用交接包及其引用资料核对片段时长、素材职责、可继续的片段和待补依赖。交接包补齐接手方所需的已定信息，并写明仍待确认的事项。

## 模型适配

| 模型或接口 | `media-translator/references/` 下的入口 |
| --- | --- |
| GPT Image | `gpt-image-translator.md` |
| MOSS-Image Base/SFT | `moss-image-translator.md` |
| Seedream（豆包） | `seedream-translator.md` |
| Nano Banana | `nano-banana-translator.md` |
| MiniMax/Hailuo H3 | `minimax-h3-translator.md` |
| H3 Ref2VA | `minimax-h3-translator.md` 与 `minimax-h3-reference.md` |
| ACE-Step 器乐 | `ace-step-translator.md` |
| YuE2 | `yue2-translator.md` |

参考资料区分模型语法、节点字段、推荐表达和项目约定。布局、画内文字、歌词、对白和时序按设计逐项核对。MOSS-Image 默认可交付 Caption。布局模式需要匹配的接口和已核对坐标，参考图可依据明确职责转为文本输入。视频依赖的图片缺失时，由设计层补足素材。稳定资产编号与模型槽位标签分别映射。

## 验证与依据

[脚本指南](scripts-guide.md#按改动选择验证)列出资源加载、委派与模型评测入口。[Skill 产物评分准则](../scripts/fixtures/skill-routing/rubric.md)覆盖版面与阅读边界、动画节奏、音乐设计、准确文本和模型输入绑定。视觉、听觉与连续性验收需要实际媒体。

画面布局、原画和色彩分工参考[东映动画制作流程](https://recruit.toei-anim.co.jp/recruit_grad/production/)与[动画美术监督平良亜梨沙访谈](https://otonari-anime.com/special/interview03.html)。不同书页的画法、漫画阅读顺序和配乐复用分别参考[轻小说插画师鵜飼沙樹访谈](https://ln-news.com/articles/109643)、[小学馆漫画讲座](https://shincomi.shogakukan.co.jp/training/006.html)与[作曲家林ゆうき访谈](https://cinema.u-cs.jp/interview/aiff2024_miburo_hayashi/)。具体模型格式随转译资料维护。
