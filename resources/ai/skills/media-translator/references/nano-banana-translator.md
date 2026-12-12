# Nano Banana：图片提示词转译

将已定图片设计转写为 Google Nano Banana 系列（Gemini 原生生图与编辑模型，含 Flash 快速系列与 Pro / 3 高精度系列）的可执行提示词与配置说明。实际模型 ID（如 `gemini-2.5-flash-image`、`gemini-3-pro-image-preview`、`gemini-3.1-flash-image-preview`、`gemini-nano-banana-3` 等）以用户调用的 Gemini API、AI Studio、Vertex AI 或封装端为准。创意、构图、人物表演、光色、文字布局与保持项均来自设计层；缺口交回设计层，不在此补设计或运行生成。

## 输入形式与核心原则

Nano Banana 原生理解完整自然语言场景简报，**不要使用逗号堆砌的标签序列（tag soup）或加权括号**。按摄影机位/景别、画风媒介、主体姿态与细节、空间构图、光影色彩与表面材质的顺序组织连贯段落，像给画师或摄影师下达具象的视觉说明。

在同时支持文本与图像输出的多模态对话接口（如 `generateContent`）中，使用明确的生成或编辑动词开头（如 `"Generate an image of..."` 或 `"Edit Image 1 to..."`），避免模型误判为纯文本问答。自然语言指令通常使用英文较稳，用户要求中文描述时遵从中文；画内准确文字无论提示语种均按原文保留。

### 正向描述原则（避免否定词反作用）

Nano Banana 没有独立 `negative_prompt` 字段，而是通过语义上下文理解整段文本。**直接写 `"no cars, no people, no clouds, no text"` 反而会激活对应名词并导致模型把它们画出来。** 必须把上游的排除要求改写为**正向空间状态**：

| 上游排除意图 | 避免写法 | 推荐正向转写 |
| --- | --- | --- |
| 桌面干净无杂物 | no laptops, no messy wires | a bare, clean wooden desk surface |
| 天空纯澈无云 | no clouds in the sky | an unbroken, clear solid blue sky |
| 招牌无字/留白区干净 | no text on the sign | a blank, unlabelled wooden signboard |
| 画面只有单人 | no other people | a solitary girl standing alone on the empty platform |

## 画面、文字排版与色彩精度

写清前景、中景、远景的空间关系、人物朝向、手部动作阶段与视线落点；多个人物分别明确各自的姿态、互动接触与服饰，避免代词歧义。用具体线条、着色方式（如 2D cel-shaded anime、soft painterly brushwork）、主光源方向与冷暖反光表达画风，不用“masterpiece, best quality, anime style”等空泛标签替代设计。

画内准确文字放入英文双引号 `""` 内，标明原语言、出现次数、所在位置、对齐方式、字形风格（如 serif、bold sans-serif、handwritten）与颜色；固定换行逐行列出。若上游指定了明确品牌色或关键主色，Nano Banana 支持在描述中直接给出 **HEX 色值**（例如 `#1626C7`），辅助色温或文字用色收敛。

若需要真实透明背景，仅在目标版本与接口确有透明参数（如新版支持 `response_format.background="transparent"` 与 RGBA PNG 输出）时于块外标注该参数；不能仅靠提示词写“transparent background”就保证输出真 alpha 通道。

## 参考图绑定与比例继承规则

Nano Banana 支持单图编辑与多图融合（Pro / 2 / 3 等高版本通常支持多张参考图，具体张数及人物/物体上限以所用子版本说明为准）。按本次实际传入顺序在提示中以 `Image 1`、`Image 2`（中文可用 `图1`、`图2`）分别说明职责，例如：角色脸型、发型与服饰取自哪张图，光影氛围取自哪张图，背景环境取自哪张图。稳定素材 ID 到顺序编号的映射放提示块外；未收到的参考图不描写可见细节。

局部编辑与多轮对话修订时，先指明唯一修改范围，再逐项列出保持不变的要素（面部特征、姿态、构图、景别、主光方向、背景与既有文字）。若接口支持二进制遮罩（`mask`），标明遮罩范围仅作局部编辑引导，并提醒无硬保证时需在成图后核验未修改区域是否偏移。

**注意宽高比继承陷阱（重要）**：
- 只在提示词正文里写 `"16:9 widescreen"` 而忽略配置参数时，接口往往退回默认 `1:1`。比例与清晰度必须在块外配置参数中显式设置。
- 单图编辑未指定输出比例时通常继承输入图比例；**传入多张尺寸不同的参考图且未锁定 `aspectRatio` 时，模型可能自动采用最后一张参考图的比例**。因此多图参考时务必在块外明确锁定目标 `aspectRatio`（或按接口要求避免与自定义像素尺寸参数冲突）。

## 块外参数与交付清单

提示块内只保留纯自然语言指令，块外按实际调用方式列出映射与参数（不把未核实的接口选项写成必然可用）：
- **参考映射**：`Image 1 / Image 2 ...` 对应的稳定素材 ID 与取用职责。
- **`aspectRatio` / `aspect_ratio`**：显式锁定目标画幅，如 `"1:1"`、`"2:3"`、`"3:2"`、`"3:4"`、`"4:3"`、`"4:5"`、`"5:4"`、`"9:16"`、`"16:9"`、`"21:9"` 等（依具体版本支持）。
- **`imageSize` / `image_size`**：如 `"1K"`、`"2K"`、`"4K"`（依模型版本支持）。
- **其他按需参数**：如支持时的 `background="transparent"`、推理档位（如 `thinking_level`）；纯虚构轻小说动漫创作通常不启用联网检索（Google Search grounding），以免引入现实杂讯。

## 示例与交付校核

以下仅作转译结构示例，不代表固定封面构图。假定上游已定：竖版 `2:3`（2K）日式二维动漫封面，保留 `IMG-001` 的短发少女身份与深蓝外套、手持合伞，置于雨夜站台偏右位置，上方三分之一浅暮色纯净留白区居中放置单行深蓝衬线中文标题 `"雨后月台"`（`#1E3A5F`），画面只有她一人。

**输入映射与参数（块外）**
- `Image 1`：`IMG-001`（仅取角色面部特征、短发造型与深蓝外套；不沿用原背景与原站姿）
- 接口参数建议：`aspectRatio="2:3"`、`imageSize="2K"`（以实际端内字段为准）

**Nano Banana 提示词**
```text
Generate a vertical 2D anime light-novel cover illustration. Using the character's facial features, short dark hair, and dark-blue coat from Image 1, show the solitary girl standing alone on the lower-right side of a rain-wet train platform, holding a closed umbrella at her side. Warm amber station lamp light contrasts with cool blue-violet twilight air. The upper third of the frame is a calm, unbroken pale twilight sky with clean, low-detail space. Place the exact Chinese title "雨后月台" once in the center of this upper space, on a single line, in crisp dark-blue (#1E3A5F) serif lettering, completely clear of the character's head and umbrella. Keep the platform clean and empty behind her, rendered in fine 2D anime linework and cel-shaded lighting.
```

交付前核对：是否已将“不要……”全部改写为正向空间描述；画内准确文案是否原样置于引号内且未夹带制作标签；多图参考职责与 `aspectRatio` 锁定是否已放于块外；未提供成图时只报告文本校核，不宣称身份一致、文字准确或构图已通过验收。
