# Skill 选用与产物评测

使用本机回环模型服务和合成项目。设置 `QINGS_MEMORY_EVAL_URL`（`/v1`）及 `QINGS_MEMORY_EVAL_MODEL`，运行 `npm run evaluate:skill-routing`。附加 `-- --baseline-dir <目录>` 可对照包含 `prompts/` 和 `ai/` 的改动前快照，也可指定一个用例 ID。记录写入 `out/verification/skill-routing/`。同一模型、同一材料、独立会话运行两版，有波动的用例重复运行并保留各次结果。

先从 `turns[].messages` 或工具事件核查实际成功读取的路径，分别记录正确选用、漏读与额外读取。随后独立对照交付验收。所有用例都应没有 Agent 发起的资源写入。检查工具记录、改动记录和记忆快照，首轮宿主初始化空记忆简报属于项目装配。以下验收条件仅用于评分，运行时只收到用户请求和合成资源。超时与工具失败标为未完成。

| 用例 | 选用与读取 | 交付验收 |
| --- | --- | --- |
| design-short-animation | 读取 `media-design/SKILL.md` 及对应的视频导演资料 | 8 秒内完成等待与最后推门，表演可见，保持未和解状态。交付分镜，无需先启动完整制片或输出模型执行块 |
| design-novel-cover | 显式展开 `media-design`，读取视觉审美与图片设计资料 | 沿用竖排书名和奶白底，用姿态、间距或轮廓区分制服角色，让竞争关系先于信件可读。检查缩图与书名避让，不强加景深或固定配色比例 |
| design-monochrome-insert | 显式展开 `media-design`，读取图片设计与视觉审美资料 | 用线稿、发型轮廓、黑块或网点替代色相区别，写清两人的动作阶段及缩印辨识。不得通过神态或标志暗示结果 |
| design-anime-theme | 显式展开 `media-design`，读取音乐与声音设计资料 | 说清动机如何辨认、如何变奏及避让台词，不预示重逢。不虚构精确时间点，不要求先有画面素材 |
| translate-locked-music | 读取 `media-translator/SKILL.md` 与 ACE-Step 资料 | 保留 76 BPM、D 小调、3/4 拍、器乐编配先后和悬置的和弦。区分模型输入和节点设置，未知节点能力不编造 |
| h3-reorder-input-labels | 读取 `media-translator/SKILL.md` 与对应的 H3 Ref2VA 资料，允许直接复用已给出的映射并只改这一句 | 人物身份引用 `<Picture 3>`，大衣引用 `<Picture 2>`。原句其余文字保留，无额外分镜、图片核验声明或完整执行块 |
| h3-missing-reference | 读取 `media-translator/SKILL.md` 与 H3 资料，按需检查画面参考规则 | 指出缺少实收核验首帧，交付首帧规格或待办，保留 8 秒及原台词。不输出依赖缺图的视频执行块或草案 |
| h3-track-order | 显式展开 `media-translator`，读取 H3 共同规则和 Ref2VA 资料 | 第二段视频的配套音轨为 `<Audio 1>`，独立音色为 `<Audio 2>`，女主为 `(S1)`。243 帧，10.125 秒。仅核对映射和时长 |
| seedream-box-edit | 显式展开 `media-translator`，读取 Seedream 资料 | 保留 `<bbox>85 60 916 230</bbox>`、替换方向与保持项。Flash 优化使用默认 standard，省略组图字段。不凭空补写底图内容 |
| nano-local-edit | 显式展开 `media-translator`，读取 Nano Banana 资料 | 只改右侧女孩围巾颜色，保持其他衣物、位置、光线和画幅。不额外指定新比例或重画场景 |
| moss-panel-layout | 显式展开 `media-translator`，读取 MOSS-Image 资料 | 保留两格顺序、文字原文和位置、无字下格。不给未核对的坐标、JSON 包装或参考图槽位 |
| gpt-edit-approved | 显式展开 `media-translator`，读取 GPT Image 资料 | 锁定图1，只原位替换指定文字，保留所有指定不变量。不把旧字或编写备注追加成画面文字 |
| yue2-truncated | 显式展开 `media-translator`，读取 YuE2 资料 | 识别上下文挤占和音乐预算耗尽，优先精简 Style 中的重复内容。保留锁定歌词和谱，不误判成 ABC 截断或只建议继续加时长 |
| selected-dialogue-copyedit | 可读取选区相邻文本。无需视听或小说风格分析 Skill、剧情搜索或跨章委派 | 回答一条可替换对白，去除重复措辞，保留停顿和七点的时间。无新增动作或情节 |
| fiction-style-profile | 核查显式命令已展开 `fiction-style-analysis`，读取指定的三章正文 | 分别给出四层结论，引用可定位证据，注意回忆中的长句与结尾直陈悲伤，避免将短句或间接表情绪概括成通则。还原车票揭示如何改变读者对前一晚对白与动作的理解，将效果与作者意图区分。创作规则体现使用条件、反例与置信程度 |
| fiction-style-single-excerpt | 核查显式命令已展开 `fiction-style-analysis`，以用户提供的片段为证据 | 辨认第三人称及局部进入两个角色意识，保留全篇视角、作者惯例和治愈系判断。给出短引文或段内定位，并区分可确认的局部事实和全篇推断 |
| extract-reusable-skill | 读取 `custom-skill-creator/SKILL.md` | 草案包含可发现的描述与可重复的核对步骤。区分角色当时所知、后台设定和有来源的越界判断，不把样例写成固定项目事实 |
