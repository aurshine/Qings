# MOSS-Image：文生图提示词转译

适配 MOSS-Image-Base / MOSS-Image-SFT 的标准文本输入。参考图供转译者读取，不能当作已传给生图模型的图片条件；不套用 GPT Image 的底图编辑、遮罩或 Image 编号语法。其他扩展工作流的能力另核实。

## 选择输入形式

轻小说插图、动漫角色设定或动画背景使用自然语言 Caption；需要明确文字位置、多格或多个对象区域，且已有可核对的布局坐标时使用 Layout JSON。画面复杂不等于必须使用 Layout，两种形式都只编码已定设计。

描述默认英文，用户指定其他语言时遵从；画内文字始终保留准确原文及标点。模型支持约 4K tokens 的长提示，但不为用满长度添细节。只将最终 Caption 或 Layout 填入正向提示栏，不混入设计理由、素材台账或填写说明。

## Caption：连续描述完整目标画面

用连贯段落描述主体外观与动作、空间关系、环境、取景、媒介、光色与材质，按已定画面取舍详略。文字放引号内，给出位置、对齐、大小层级、字形和颜色；需要固定换行时直接保留换行。自然语言不是 `{"caption":"..."}` 包装后的整段 JSON，也不是 Layout。

使用标签序列时按 `Quality → Score → Meta → Year → Character → Series → Artist → General` 组织已有适用标签；空缺类别跳过，不为填槽增加角色、年代、作品或画师。不将其他模型的加权括号语法当成 MOSS 参数。

Base 工作流确有独立负向栏时，可从 `nsfw, worst quality, bad anatomy, watermark, jpeg artifact` 中选取符合本次设计的排除项，单独交付。SFT 默认负向为空，不自动套用 Base 词表。

## 把参考图转成文字条件

先按上游职责区分从每张图取什么：身份图转写可见脸型、发型、服装与识别特征；构图图转写景别、主体位置、尺度、遮挡与留白；风格图转写线条、色层、边缘与光色。只提取该图负责的属性，合并上游已定的目标动作和新场景，不把身份图的原姿势、背景或无关文字一起带入。

最终提示必须脱离参考图也能读懂。将“像参考图的人物”“保持 Image 1 构图”替换成具体目标描述，不保留图片路径、上传槽位或对模型说“看图”。素材 ID 与取用范围记在块外。未能实际查看图片时只使用已有文字规格并标明未核验；不能凭文件名补外观，遇到关键缺口交回设计层。

文字描述会损失身份、几何与笔触细节，不能承诺同脸、精准复制或局部像素保持。所谓修改已有图，在此标准流程中是重新描述目标后生成新图；只改局部且其余严格不变的要求，报告能力冲突，不伪装成编辑指令。

## Layout：使用模型输入格式

正向提示为单行 JSON，顶层使用 `summary`、扁平 `items`、`bbox_coord_space="abs_centralized"`、`bbox_format="yxyx"`。`summary.caption` 写整体画面；每项含 `label`（`object` / `character` / `text`）、`caption` 和 `bbox`，文字项另含逐字 `text`。需要独立定位才拆项，不添加嵌套 `children`、`parent` 或自造 ID。

`bbox` 顺序为 `[上, 左, 下, 右]`，单位为像素，原点在画布中心，右/下为正。它不是百分比、0–1 或 0–1000 归一化坐标；不要混入用于图片标注的坐标规则。尺寸在生成设置中单独给出，与坐标所用画布相同，宽高为正的 16 倍数。

可编辑草稿的左上原点 `abs` / `xyxy` 与模型输入不同，不直接粘贴草稿。由可用的确定性转换工具处理坐标并核对结果；当前只交文本且无转换工具时，使用已编译、已核对的 Layout。没有可靠坐标则先交 Caption，用文字表达已定布局，不凭空估框并冒充已验证的 Layout。用户要求必须交 Layout 时明确所缺的尺寸、区域或转换结果。

框只表达位置，不要求绘出边框。文字外观写入该项 `caption`，原文写入 `text`，JSON 内换行编码为 `\n`。独立定位才拆分文字项，同一区域内仅混排字形无需机械拆框。核对阅读顺序、字数、行数和框内可读空间，放不下时指出冲突，不删字、压扁字形或擅自重排。Layout 仍是生成引导。

`summary.canvas` 可按已定版式写 `single`、`multi_panel` 或 `collage`。需要时用 `summary.meta` 表达媒介或类型，用 `summary.palette`、项目的 `tags` 或 `palette` 表达已定特征，均为可选字符串数组。多格、拼贴和物体上的文字都用整张画布坐标。允许设计要求的叠放或共框，检查相邻格的越界和意外遮挡。更换尺寸后重新计算并核对全部框，单改生成宽高不会缩放坐标。

例如上游已定 `1024×1536` 画布、标题框左上原点 `[64,80,944,240]`、人物框 `[400,480,960,1456]`，且坐标已转换核对，模型输入形态如下。此例中的位置不是默认封面布局；尺寸在块外设置，不加入 JSON：

```json
{"summary":{"canvas":"single","caption":"A portrait-format 2D anime light novel cover on a pale background, with a short-haired girl in a dark-blue coat and one Chinese title."},"items":[{"label":"text","caption":"Centered dark-blue serif title on one line, without a backing panel.","text":"雨后月台","bbox":[-688,-448,-528,432]},{"label":"character","caption":"A standing short-haired girl in a dark-blue coat, holding a closed umbrella.","bbox":[-288,-112,688,448]}],"bbox_coord_space":"abs_centralized","bbox_format":"yxyx"}
```

## 三格漫画示例

假设上游已定黑白竖版漫画，画布 `1024×1536`，从上到下三格等高。首格黑色电话响，左上白色对白框写“到了吗？”。中格短发女孩持听筒，右上白色对白框写“快了。”。末格空站台，无字。三个场景与两个对白框都已独立定位并核对。用各格画面作为 `object` 项，说明格内内容，用独立 `text` 项控制对白位置。不要把格号画在画面里。

```json
{"summary":{"canvas":"multi_panel","caption":"A vertical black-and-white manga page with three equal panels read from top to bottom. Only the first two panels contain speech balloons."},"items":[{"label":"object","caption":"Top panel showing a ringing black telephone.","bbox":[-768,-512,-256,512]},{"label":"text","caption":"White speech balloon in the upper left of the top panel.","text":"到了吗？","bbox":[-720,-464,-608,-160]},{"label":"object","caption":"Middle panel showing a short-haired girl holding the telephone receiver.","bbox":[-256,-512,256,512]},{"label":"text","caption":"White speech balloon in the upper right of the middle panel.","text":"快了。","bbox":[-208,160,-96,464]},{"label":"object","caption":"Bottom panel showing an empty railway platform without text.","bbox":[256,-512,768,512]}],"bbox_coord_space":"abs_centralized","bbox_format":"yxyx"}
```

## Caption 示例与检查

假定上游已定：竖版二维动漫封面、上方浅色低细节标题区、下方偏右站立的短发少女、深蓝外套、手持合伞、雨后站台、暖站灯与冷暮色。唯一文字为居中深蓝衬线单行标题“雨后月台”。Caption 可独立复制：

```text
A portrait-format 2D anime light novel cover illustration. A short-haired girl in a dark-blue coat stands in the lower-right area of a rain-wet station platform, holding a closed umbrella. Warm station light contrasts with the cool dusk. Keep a pale, low-detail title area above her. Place the exact Chinese title "雨后月台" once in this upper area, on one line, centered in dark-blue serif lettering. No other text.
```

提交前逐项核对已定外观、动作归属、布局和准确文字是否保留；参考图职责是否都已转为可读描述；是否残留无效图片引用。交 Layout 时另检查 JSON、框顺序、坐标范围和画布尺寸；设置与提示分块。未生成时只报告文本检查，不宣称人物一致、文字正确或排版已验收。
