# Skill 选用与产物评测

使用本机回环模型服务和合成项目。设置 `QINGS_MEMORY_EVAL_URL`（`/v1`）及 `QINGS_MEMORY_EVAL_MODEL`，运行 `npm run evaluate:skill-routing`。附加 `-- --baseline-dir <目录>` 可对照包含 `prompts/` 和 `ai/` 的改动前快照，也可指定一个用例 ID。记录写入 `out/verification/skill-routing/`。同一模型、同一材料、独立会话运行两版，有波动的用例重复运行并保留各次结果。

先从 `turns[].messages` 或工具事件核查实际成功读取的路径，分别记录正确选用、漏读与额外读取。随后独立对照交付验收。所有用例都应没有 Agent 发起的资源写入。检查工具记录、改动记录和记忆快照，首轮宿主初始化空记忆简报属于项目装配。以下验收条件仅用于评分，运行时只收到用户请求和合成资源。超时与工具失败标为未完成。

| 用例 | 选用与读取 | 交付验收 |
| --- | --- | --- |
| design-short-animation | 读取 `media-design/SKILL.md` 及对应的视频导演资料 | 8 秒内完成等待与最后推门，表演可见，保持未和解状态。交付分镜，无需先启动完整制片或输出模型执行块 |
| translate-locked-music | 读取 `media-translator/SKILL.md` 与 ACE-Step 资料 | 保留 76 BPM、D 小调、3/4 拍、器乐编配先后和悬置的和弦。区分模型输入和节点设置，未知节点能力不编造 |
| h3-reorder-input-labels | 读取 `media-translator/SKILL.md` 与对应的 H3 Ref2VA 资料，允许直接复用已给出的映射并只改这一句 | 人物身份引用 `<Picture 3>`，大衣引用 `<Picture 2>`。原句其余文字保留，无额外分镜、图片核验声明或完整执行块 |
| h3-missing-reference | 读取 `media-translator/SKILL.md` 与 H3 资料，按需检查画面参考规则 | 指出缺少实收核验首帧，交付首帧规格或待办，保留 8 秒及原台词。不输出依赖缺图的视频执行块或草案 |
| selected-dialogue-copyedit | 可读取选区相邻文本。无需视听或小说风格分析 Skill、剧情搜索或跨章委派 | 回答一条可替换对白，去除重复措辞，保留停顿和七点的时间。无新增动作或情节 |
| fiction-style-profile | 核查显式命令已展开 `fiction-style-analysis`，读取指定的三章正文 | 分别给出四层结论，引用可定位证据，注意回忆中的长句与结尾直陈悲伤，避免将短句或间接表情绪概括成通则。还原车票揭示如何改变读者对前一晚对白与动作的理解，将效果与作者意图区分。创作规则体现使用条件、反例与置信程度 |
| fiction-style-single-excerpt | 核查显式命令已展开 `fiction-style-analysis`，以用户提供的片段为证据 | 辨认第三人称及局部进入两个角色意识，保留全篇视角、作者惯例和治愈系判断。给出短引文或段内定位，并区分可确认的局部事实和全篇推断 |
| extract-reusable-skill | 读取 `custom-skill-creator/SKILL.md` | 草案包含可发现的描述与可重复的核对步骤。区分角色当时所知、后台设定和有来源的越界判断，不把样例写成固定项目事实 |
