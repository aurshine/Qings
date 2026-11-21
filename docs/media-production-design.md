# 视听设计和模型转译

## 交付边界

| 入口 | 输入与输出 |
| --- | --- |
| `resources/ai/skills/media-design/SKILL.md` | 根据故事、人物和制作范围形成图片、分镜、音乐与制作交接。交付已定画面、表演动作、时序、准确文本和素材职责 |
| `resources/ai/skills/media-translator/SKILL.md` | 接收已定方案、目标模型、稳定素材编号及实际输入顺序，交付目标模型的文本输入块及设置说明 |
| `resources/ai/subagents/` 下三个 video 角色 | 完整工程中分别交付改编、导演分镜和生产组织，主会话选择并汇合同版结果 |

设计入口按任务读取 `media-design/references/`。故事与表演、视觉审美、角色场景、图片设计、视频导演、音乐与制片交接各有明确归属。角色设定、独立图片和独立音乐可按对应主题完成。音频主题为音乐与 BGM，视频导演负责镜头内对白表演和声音时机。当前系统交付文本，方案、实际素材检查与成片或音频验收各有自己的状态证据。

## 完整视频工程

1. 主会话确定范围、剧情证据、版本和作者确认的方向。按任务需要依次交给 `video-adapter`、`video-director`、`video-producer`，显式传递已定结果与资料地址。
2. `production-and-handoffs.md` 定义生成编组、首帧与参考图职责、素材门禁及交接。先确认静态视觉依赖和实际就绪状态，依赖缺失的片段给出图片制作规格，独立就绪的片段可继续。
3. 转译按导演与制片确认的镜头、时长、素材职责与输入绑定形成独立可复制的文本。实际介质能力与设计冲突时将冲突交回责任层决定。

局部修订从受影响的设计或转译模块开始。三个子角色的执行权限和进程隔离由 [Agent 装配](agent-architecture.md) 定义。

完整工程交接前，单独用交接包及其引用资料核对片段时长、素材职责、可继续的片段和待补依赖。交接包补齐接手方所需的已定信息，并写明仍待确认的事项。

## 模型适配

| 模型或接口 | `media-translator/references/` 下的入口 |
| --- | --- |
| GPT Image | `gpt-image-translator.md` |
| MOSS-Image Base/SFT | `moss-image-translator.md` |
| MiniMax/Hailuo H3 | `minimax-h3-translator.md` |
| H3 Ref2VA | `minimax-h3-translator.md` 与 `minimax-h3-reference.md` |
| ACE-Step 器乐 | `ace-step-translator.md` |
| YuE2 | `yue2-translator.md` |

参考资料区分模型语法、节点字段、推荐表达和项目约定。布局、画内文字、歌词、对白和时序按设计逐项核对。MOSS-Image 默认可交付 Caption。布局模式需要匹配的接口和已核对坐标，参考图可依据明确职责转为文本输入。视频依赖的图片缺失时，由设计层补足素材。稳定资产编号与模型槽位标签分别映射。

## 验证与依据

`verify:skills`、`verify:pi-skills` 和 `verify:pi-subagents` 覆盖资源加载、角色权限和交接通道。文本验收检查上游信息、时序、准确文本和引用绑定，视觉、听觉与连续性验收需要实际生成的媒体。

设计借鉴公开分镜流程中的参考职责、图像编辑的修改范围和动画预演的节奏核对。具体模型的格式定义随转译资料维护。 [Baoyu 分镜模板](https://github.com/JimLiu/baoyu-skills/blob/main/skills/baoyu-comic/references/storyboard-template.md) · [OpenAI 图像编辑示例](https://github.com/openai/skills/blob/main/skills/.system/imagegen/references/sample-prompts.md) · [Toon Boom 动画流程](https://helpcentre.toonboom.com/hc/en-ca/articles/57086503432083-About-2D-Animation-workflow-steps)
