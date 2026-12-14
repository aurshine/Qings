# Nano Banana：图片提示词转译

将已定设计转为 Gemini 原生图片生成与编辑提示。先区分 Gemini 2.5 Flash Image、3 Pro Image、3.1 Flash Image、Nano Banana 3 等模型及 Gemini API、AI Studio、Vertex AI 或封装端。模型 ID 与设置按实际入口核实。构图、人物表演、光色、文字布局与保持项来自设计层，不在此补设计或运行生成。

## 输入形式与核心原则

用连贯的自然语言交代用途与明确的生成或编辑动作。在同时支持文本与图像输出的接口中，可以用“生成一张……”或 `Edit Image 1 ...` 开头。中英文均可，画内原文保留原语言。不堆砌标签或加权括号。

机位、景别或光向影响构图时可前置。复杂场景按背景、中景、前景分步写清已有内容，每层标明主体位置、遮挡和接触关系。分步是同一张图的空间描述，不拆成多次生成。简单编辑直接说改变项和保持项。

### 排除要求

原生生图用自然语言描述目标。优先把孤立的否定词串改成可见状态，保留必要的排除条件和编辑边界。改写不能引入材质、颜色、场景或额外限制。

| 上游排除意图 | 避免写法 | 推荐正向转写 |
| --- | --- | --- |
| 桌面干净无杂物 | no clutter, no mess | a clean, bare desktop |
| 天空纯澈无云 | no clouds | a clear, cloudless sky |
| 招牌无字 | no text on the sign | a blank sign |
| 画面只有指定女孩一人 | no other people | the girl is the only person in the frame |

## 画面、文字排版与色彩精度

写清前景、中景、远景的空间关系、人物朝向、手部动作阶段与视线落点；多个人物分别明确各自的姿态、互动接触与服饰，避免代词歧义。用具体线条、着色方式（如 2D cel-shaded anime、soft painterly brushwork）、主光源方向与冷暖反光表达画风，不用“masterpiece, best quality, anime style”等空泛标签替代设计。

先单独核对要画出的文案和语言，再将准确文字放进双引号。标明已定的出现次数、所在位置、对齐、字形与颜色，固定换行逐行列出。已有字体名或 HEX 色值（如 `#1626C7`）可以直接写入，成图仍需核对。不得为方便生成改写锁定文案。

透明切图仅在接口支持时设置。Nano Banana 3 的 Interactions API 使用 `response_format.background="transparent"`，MIME 类型为 `image/png` 或省略，不能配 JPEG。文字只描述需要保留的主体、边缘和透明要求，避免提到棋盘格或白底。其他接口先核对字段，最终检查实际 alpha。

## 参考图绑定与比例继承规则

按实收顺序写 `Image 1`、`Image 2`（中文可用“图1”“图2”），逐一指定身份、服饰、光色或背景来源，稳定 ID 映射放块外。核对具体模型的总图数及人物、物体参考限制，未查看素材不描写可见细节。

- 局部编辑可用文字、圈选或箭头说明区域。边界要求更细且端点支持二进制遮罩时，单列底图与遮罩的角色、尺寸和作用范围。遮罩不能代替未修改区域的成图核查。
- 同一会话沿用已认可的结果，每轮用短指令说明一项变化和关键保持项。独立请求须重新提供底图与必要参考，不能依赖“和上次一样”。
- **Gemini 2.5 Flash Image** 编辑通常沿用输入比例，混合比例的多图输入可能跟随最后一张。不要为调整画幅擅自交换已绑定的素材。
- **Nano Banana 3** 文生图可从提示推断比例。目标画幅已锁定的新图或大幅换景，优先在支持的配置中显式指定。沿用上一轮画布的小改动可省略比例与尺寸，勿套用其他型号的默认值。

## 块外参数

根据接口选一套字段。比如 Interactions 的 `response_format.aspect_ratio`、`response_format.image_size`，或相应 SDK 的 `imageConfig.aspectRatio`、`imageConfig.imageSize`。Nano Banana 3 密集文字和细节可考虑 2K。复杂多语言排版或多对象定位可在支持时提高推理档位，简单修改沿用适用默认值。纯虚构任务通常无需联网检索。未核对的配置只写目标要求。

## 示例：双人分层构图与后续修改

假设已定横幅 16:9、2K、二维动漫中远景。背景是雨夜车站灯光，中景右侧灰衣男孩站在站台钟下，前景左侧短发女孩穿深蓝外套，手握合伞，二人对视，伞不挡男孩。仅此两人。图1（`IMG-01`）提供女孩身份与服装，图2（`IMG-02`）提供男孩身份与服装，均不沿用原场景和姿势。Nano Banana 3 新图按目标接口在块外指定 16:9 和 2K。

```text
Generate a 2D anime illustration in a medium-wide shot. In the background, station lights shine through the night rain. In the right middle ground, place the boy from Image 2 in his gray clothes beneath the platform clock. In the left foreground, show the short-haired girl from Image 1 in her dark-blue coat holding a folded umbrella clear of the boy. Preserve each character's facial features and clothing from their respective reference. They look at each other and are the only people in the scene.
```

若用户下一轮只要求将女孩外套改成 `#1E3A5F`，且沿用已确认的上一轮成图：

```text
Change only the girl's coat color to #1E3A5F. Keep both faces, their eye contact, poses, the umbrella, background, lighting and framing unchanged.
```

交付前检查原文、排除条件、空间关系及素材职责是否保留，设置是否符合本轮接口。未收到结果只报告文本核查。
