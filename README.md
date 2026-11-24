# 星幕 · Luma Engine

在浏览器中创作和游玩 GalGame。React 工作台用于编排角色、场景、对话和分支，Bun + Elysia 后端将作品与试玩进度保存在本地 SQLite 中。首次启动会载入可直接试玩的《雾岛来信》。

## 图文使用手册

安装依赖后，在仓库根目录运行 `bun run docs:dev`，即可打开[本地图文手册](http://127.0.0.1:5174/)。手册使用 VitePress 的 `next` 版本编写，包含工作台、舞台、分支回溯、手机和模型设置的实机截图。也可以直接阅读[快速开始](docs/guide/getting-started.md)。

运行 `bun run docs:build` 生成静态站点到 `docs/.vitepress/dist/`，再用 `bun run docs:preview` 在本机 4174 端口预览。

## 本地启动

安装 Bun 1.4.5，然后在仓库根目录运行以下命令。SQLite 驱动随 Bun 提供。[Bun 安装指南](https://bun.sh/docs/installation)

```sh
bun install --frozen-lockfile
bun run dev
```

首页会进入上次打开作品的独立舞台。也可直接进入管理端编辑作品。[游玩舞台](http://127.0.0.1:5173/) · [创作工作台](http://127.0.0.1:5173/studio)

开发时 Vite 将 `/api` 请求代理到本机 3001 端口。首次试玩可使用默认的「本地演示」，选择「接过她手中的信」就会从站台进入值班室。

要用一个进程运行构建后的工作台，先退出开发服务，再运行以下命令。构建版的舞台与工作台共用同一服务。[游玩舞台](http://127.0.0.1:3001/) · [创作工作台](http://127.0.0.1:3001/studio)

```sh
bun run build
bun run start
```

## 从空白作品制作一个分支

工作台支持创建和切换多部作品。打开「我的作品」，勾选「包含试玩进度和存档」即可将整部作品和全部存档导出到一个 `.luma.json` 文件；取消勾选可分享从头开始的作品。导入作品包会创建独立副本。单个命名存档可在舞台的「我的存档」中用 `.luma-save.json` 文件单独导入或导出。[作品管理图文指南](docs/guide/studio.md) · [存档图文指南](docs/guide/branches.md)

1. 点击顶部作品名，输入新作品的名称并点「创建」。进入「剧本工坊」，填写剧情大纲和全局世界观，再点「保存作品设定」。世界观适合记录整部作品通用的时代、地理和规则，AI 创作、选项重抽和自由续写都会参考它。
2. 在「角色卡」中选择或新建角色，可编辑姓名、描述、性格、开场白、初始情境和对话示例，再点「保存角色卡」。在「世界书」中可编辑条目正文、触发词和启用状态，例如以「车票」触发一段有关末班车的传闻。
3. 在「场景库」中依次创建「站台」和「值班室」。为各场景添加台词、背景和出场立绘，分别保存。
4. 回到「站台」，在「分支选项」中添加「找站长问路」，将目标设为「值班室」并保存。点击「进入舞台」，从「站台」开始试玩，选择这项行动即可检验场景跳转。
5. 接入模型后，将某个选项的目标设为「自由续写」，或在试玩时直接输入「把车票递给站长」。模型将结合剧情历史、角色设定和命中的世界书条目续写对白，并给出三个下一步行动。重抽只更换当前选项，选择行动才推进剧情。

每部作品会自动保存当前试玩进度，也可以保留多个命名存档。刷新页面或重启服务后可以继续。本地演示的选项和回应来自作品内的素材与预设动作，自由生成内容需要连接语言模型。

打开工作台的「剧情路线图」，可以沿连线查看每个场景的来源、分支条件和选择后的效果。「路线检查」会列出缺失的跳转目标，以及从所选起点沿固定选项走不到的场景。点击选项旁的编辑按钮就能回到场景库修改。[剧情路线图图文指南](docs/guide/story-map.md)

## 存档、剧情分支与回溯

作品可以定义开关和数值，为选项设置条件及选中后的效果，并指定带名称的结局场景。变量和结局随存档、回溯和导入导出一起恢复。《雾岛来信》中从月台「接过她手中的信」，再在值班室「请站长辨认邮戳」，即可体验结局「寄往明天」。[剧情变量、条件分支与结局图文指南](docs/guide/story-rules.md)

- 要**保存或读取进度**，点击舞台对白框下方的「存档」或按 **S**。输入名称即可保存当前这句对白，之后可从同一面板读档。存档包含当时的对白位置、游戏时间、可选行动、日记、演出指令、导演对话、手机私聊和 CG 相册。作者在工作台修改的角色卡和场景素材继续使用最新版本。
- 要**回到选择点**，打开「舞台菜单 → 剧情分支与回溯」，也可以从日记进入。每次选定行动或提交自定义行动并成功推进后，引擎都会记下离开前的位置。点击某个行动旁的「重选」，就能再次看到当时的选项。已经生成的 AI 剧情随路线保存。
- 要**尝试另一条路线**，可以在《雾岛来信》的月台选择「接过她手中的信」，进入值班室，再回溯到月台并选择「沿着铁轨望向海边」。你可以从分支记录回到值班室继续游玩。读档、回溯或重新开始时，引擎都会保留离开时的进度。

分支和命名存档按作品保存在 SQLite 中。旧版试玩可以从现有进度开始存档和记录选择点；升级前各回合的对白仍可在日记中查看。

## 沉浸舞台、游戏时间和现场改写

每部作品有独立的游玩地址 `/play/作品ID` 和创作地址 `/studio/作品ID`。在舞台上用左右方向键翻对白，「选择行动」可选择分支、重抽或输入自己的行动。「日记」可回看发生过的剧情。「舞台菜单」中可以重新开始，在支持的浏览器中还可切换全屏。

游戏时钟默认从第 1 天 17:30 开始，每次行动推进 30 分钟，跨过午夜进入下一天。翻对白、看日记、询问 AI 和重抽选项均不耗时。「剧本工坊 → 游戏时间」可设置开场时间与每次行动的分钟数，设为 0 即可手动推进。点击舞台上的时钟，可直接更改当前回合的日期和时间，日记保留以前回合的时间。

05:00 至 08:00 为清晨，08:00 至 17:00 为白昼，17:00 至 19:00 为黄昏，其余时间为夜晚。「场景库 → 舞台画面」支持分别上传图片或填写地址。舞台优先显示对应时段的专图，缺省时使用默认图并调整光照。AI 生成选项和续写时也能读取故事时间。

点击「AI 对话」（快捷键 T），可以直接追问剧情，或输入「把时间改到晚上九点，只改我正在看的这一句，让澪提到灯塔」。对话使用当前对白、游戏时间和已有聊天作为上下文。工具执行期间，画面可预览新的时间、台词或素材；完成后才将修改与聊天记录一起保存。点击「停止」会撤回本次未保存的预览。重新开始一轮游玩会同时重置进度、日记和本次对话。

## 配置对白框

在「剧本工坊 → 作品设定 → 对白框样式」编辑并预览实际台词，最后点「保存作品设定」。

- **所有人共用**时，角色和旁白使用同一套样式。选择**按角色覆盖**后，可以先编辑默认对白框，再从「编辑目标」选择角色，只调整需要变化的项目。切回共用模式会保留这些覆盖。已绑定角色的对白按角色 ID 匹配，因此显示别名也能使用正确样式；未绑定时按唯一同名角色匹配，旁白和无法识别的发言人使用默认样式。
- 可设置字体、字号、文字和姓名颜色、边框、圆角，以及对白框在舞台的顶部、中央或底部。**背景素材**支持上传图片或 SVG、填写图片地址、直接粘贴 SVG 源码。素材可裁切铺满、完整显示或拉伸填满，背景不透明度只影响底色和图像。角色选择「无背景图」可移除继承的图片。
- **让 AI 设计对白框**会修改当前编辑目标。例如，选中星野澪后输入「用深蓝底、暖金色姓名，在两侧用 SVG 画出信封折线，中间留给对白」。要一次设计多名角色，可以在「AI 多步创作」中要求「按角色分别设计，让澪用信纸纹样，站长用车票边框，旁白沿用默认」。也可在舞台「AI 对话」中现场调整，成功后会保存为作品样式。

## 主角的手机

在舞台右上角点击「手机」或按 **P**，可以在任意一句对白中查看角色、发消息或翻相册。收起手机后从原来那句继续，使用手机不消耗游戏时间。

- **角色状态**随当前读到的对白更新。可以查看谁正在发言、角色的造型和最近说过的话，也可以从角色详情直接进入私聊。
- **私聊**按角色保存。即使角色当前不在场，也能给对方发消息。接入模型后，角色结合自身设定、截至当前对白的剧情和双方此前的消息回复。本地演示也可试聊。收起手机后仍可继续等回复。
- **相册**按本次游玩收录遇到的事件 CG。同一张图只收录一次。若场景有独立夜景，看到夜景后即可与默认图分别查看。例如，在《雾岛来信》的开场月台把时钟从 17:30 调到 21:00，相册中就能翻看两张月台 CG。

私聊和相册随试玩进度保存在 SQLite 中。重新开始会建立新的手机记录。旧版存档首次打开时，相册会用剧情日记中保留的场景和时间补录可还原的 CG。

## 编排 CG 和多人立绘

在「场景库 → 舞台画面 → 画面模式」选择「整张 CG」或「背景 + 角色立绘」。事件 CG 独占舞台美术层，分层场景在背景上按从左到右的出场顺序摆放角色。两种模式分别保存默认图和分时段图片，可以随时切换。

在「角色卡 → 角色立绘 → 立绘类型」选择静态图片、动态 GIF 或 Live2D 模型。图片和 GIF 支持文件上传及 URL。Live2D 支持 Cubism 3/4 的 `.model3.json` 入口，可粘贴模型地址，或点击「导入模型目录」选中包含入口、`.moc3`、纹理和动作文件的目录。模型包按原有相对路径存入 SQLite。点击「预览模型」检查后保存角色卡。GIF 和 Live2D 都可以配置备用静态图。

Live2D 使用 WebGL，按需加载 Cubism Core。在线使用默认的官方托管 Core。离线使用时，可将官方 SDK 中的 `live2dcubismcore.min.js` 放到 `apps/web/public/live2d/`，若使用生产前端需要重新构建。远程模型的入口、纹理和动作都需要允许浏览器跨域读取。[Live2D 官方 Web SDK](https://www.live2d.com/en/sdk/download/web/)

在分层场景的「出场角色」中添加、排列角色。「按出场顺序同屏」会同时呈现演员，并突出当前发言者；「按对白轮流展示」只显示当句角色。对白可按角色 ID 绑定，即使发言栏显示别名也能定位到正确的立绘。旁白沿用上一位在场发言者，场景开头默认使用队首角色。

《雾岛来信》的开场月台使用事件 CG。选择「接过她手中的信」进入值班室，翻到第二句看站长从左侧走到澪身前，第三句站长离开，澪走向中央。再选择「带着车票去海边」可体验轮流出场。

## 角色造型、表情差分与逐句演出

在「角色卡 → 角色立绘」选择「新增造型」，可以为同一角色保存制服、雨衣等多套形象。每套造型独立选择静图、GIF 或 Live2D。静图和 GIF 可添加带名称的表情差分，上传与原立绘同构图、同尺寸的完整替换图，切换时人物位置会保持一致。默认造型继续使用原角色卡中的立绘。

Live2D 目录导入时会记录模型自身提供的动作和表情。对已有模型或远程模型地址，点击「读取动作与表情」，可在模型预览中选择表情、播放或重播动作，最后保存角色卡。动作以组名和组内序号定位，表情使用模型清单中的名称。

在「场景库 → 场景对话」展开某句的「角色演出」，为需要变化的在场角色分别指定造型、表情和本句动作。发言时也可以安排听众的反应。在连续的同场景对白和回合中，造型和表情沿用上次选择；换到另一套造型时使用其默认表情，也可在同一句指定新表情。动作在进入指定行时触发一次，可在相邻两句分别安排同一动作重播。翻回已读对白会按那一句的编排还原。

舞台上有两种 AI 用法。

- **自动演出**：连接模型后，在舞台菜单开启此选项。读到未编排的分层场景对白时，AI 会结合剧情、发言和角色当前状态，从已登记素材中选择演出。决定保存在当前试玩进度中，回看和刷新时直接沿用。此选项默认关闭，按浏览器和作品记忆。
- **实时导演**：在「AI 对话」中输入「让澪保持雨衣，在听站长说话时露出释然的微笑」。工具执行时舞台立即预览，任务完成后保存，也可提前停止。仅改变一个角色的演出时，其余角色和当前台词保留。

《雾岛来信》的值班室展示澪作为听众微笑，海岸场景使用她的雨后外套与对应的微笑差分。

## 开场站位与逐句走位

1. 在「场景库」选择分层场景，打开「出场角色」中某人的「开场站位」。可让演员开场登场或候场，并在站位图上点击或拖动，设置角色脚底中心的位置。方向键可以微调，按住 Shift 步幅更大。
2. 展开目标对白的「角色演出」，选中演员，打开「出入场与走位」。可以只指定「进场」或「退场」，也可以同时指定横纵位置、缩放和层级。例如，让候场的站长在第二句进场，从左侧走到横向 39% 的位置，放大至 1.06 倍。保存场景后，从该场景重新开始即可查看剧本编排。
3. 每项设置独立继承。横纵坐标均在 0–100% 之间，从左上角起算；缩放范围为 0.1–3 倍，以脚底中心为锚点。层级为 -20 至 20 的整数，数值较大的演员显示在前，同层按出场名单顺序叠放。演员退场后仍保有自己的站位，其他人也可以继续在原处表演。翻回前一句能重现那句的布局，跨场景后从新场景的开场设置开始。

开启「AI 自动演出」后，模型可为未编排的对白安排进退、移动、缩放和前后层级，即使角色只有一张静图也可以使用。要现场改当前这一句，可以在「AI 对话」里说「让站长从左侧进场，靠近澪，放大一点并站到前层」。工具执行时会实时预览。成功后写入本次试玩进度；需要反复使用的固定走位可保存在场景剧本里。

## 接入语言模型

在「模型设置」选择服务、填写模型 ID 并保存。模型 ID 以所用服务实际提供的名称为准。服务端通过 Vercel AI SDK 发起请求。[AI SDK 模型提供方文档](https://ai-sdk.dev/docs/foundations/providers-and-models)

| 服务 | 填写方式 |
| --- | --- |
| OpenAI、Anthropic、Google Gemini | 输入可用的模型 ID 和相应密钥。使用供应商默认地址时，API 地址可留空。模型需要支持结构化输出。 |
| OpenAI 兼容接口 | 填写 Chat Completions 服务的基础地址，例如 `http://127.0.0.1:11434/v1`、已加载的模型 ID 和服务所需的密钥。模型需要能按提示返回 JSON。 |

选择要修改的内容，点击相应的 AI 按钮并写下要求。例如，在角色卡中输入「只把开场白改成一句关于潮汐的问候」，或在剧本工坊点击「让 AI 修改世界观」，输入「加入一条规则：只有退潮时才有人能读懂旧车票上的字」。提交时会先保存当前手动编辑，再把修改结果写回作品。也可以通过同一流程创作角色、编辑世界书条目、场景、对白和绘图提示词。

## 用一个目标完成多步创作

在「模型设置」中选择支持工具调用的模型，然后打开侧栏的「AI 多步创作」。例如，输入「给雾岛新增一位向导林舟，让她能用灯语辨路。把灯语规则写进世界书，再写一个她出场的灯塔场景，给玩家两个行动选项」并点击「执行创作」。

引擎通过 AI SDK 的 `ToolLoopAgent` 把工具结果送回模型，由模型决定下一步。模型可查阅当前草稿，修改作品名、大纲和世界观，创建或编辑角色卡、世界书和场景。场景工具也可写对白、选项及跳转目标。创建素材会返回实际 ID，供后续步骤绑定角色或连接分支。配置生图适配器后，模型还可以按要求调用立绘或背景生成。[AI SDK 工具循环文档](https://ai-sdk.dev/docs/agents/loop-control)

任务完成后，页面显示摘要与工具记录。作品改动一次写入 SQLite。运行中点击「停止」、工具出错且修正失败，或用尽 12 轮仍未完成时，当前任务的草稿会被丢弃。已经发给外部模型或生图服务的请求可能已产生用量。单个素材的「让 AI 修改」和试玩中的动态选项仍可独立使用。

## 导入 SillyTavern 素材

在「剧本工坊」点击「导入 SillyTavern 文件」，选择角色卡 JSON、带 `chara` 或 `ccv3` 元数据的 PNG，或独立世界书 JSON。JSON 角色卡支持平铺字段和 V2/V3 的 `data` 结构。PNG 图片会作为角色立绘保存，卡内嵌的 `character_book` 会一并加入作品。支持 `entries` 为数组或按 UID 索引的世界书。导入器保存原始字段，试玩时按启用状态、关键词和常驻标记使用世界书条目。[角色卡 V2](https://github.com/malfoyslastname/character-card-spec-v2) · [角色卡 V3](https://github.com/kwaroran/character-card-spec-v3)

## 接入生图服务

「模型设置」中的「生图适配器地址」接收一个 HTTP POST。适配器负责将请求转换为 Nano Banana 调用或 ComfyUI 工作流，等待生成完成，再返回结果。当前提供通用 HTTP 适配接口，供应商凭据和工作流由适配器管理。

请求的 `kind` 可取 `portrait` 或 `background`。编辑已有图片时会附带可选的 `referenceUrl`。

```json
{
  "kind": "background",
  "prompt": "傍晚的海边值班室，木桌上亮着一盏暖黄色台灯"
}
```

适配器返回浏览器可访问的图片绝对地址，也支持图片 data URL。

```json
{ "url": "http://127.0.0.1:8000/images/station.webp" }
```

在角色或场景中填写画面提示词，点击相应的生成按钮即可更新静态立绘、背景或事件 CG。GIF 和 Live2D 角色的生图结果写入备用静态图。「AI 设计角色立绘」或「AI 设计场景背景」会先调用语言模型，已配置生图服务时也会生成图片。仅配置文本模型时可保存提示词，之后再绘制。

## 数据与开发

项目采用 Bun workspaces。后端默认监听 `127.0.0.1:3001`，可用 `HOST` 和 `PORT` 调整。作品、上传的图片与 Live2D 模型包、试玩进度、模型配置与保存的 API 密钥位于 `data/studio.sqlite`。可用 `DATA_DIR` 指定数据目录。备份或迁移时请先停止服务，再复制整个数据目录。

| 路径 | 内容 |
| --- | --- |
| `apps/web` | React 工作台、试玩界面、模型设置，以及内置美术素材 |
| `apps/server/src` | Elysia 路由、SQLite 存储、试玩逻辑、AI 调用、导入器和生图适配接口 |
| `apps/server/test` | API、持久化、导入及模拟模型服务的集成测试 |
| `packages/shared/src` | 前后端共用的数据类型与示例作品 |

运行 `bun run typecheck` 检查类型，`bun test` 运行测试，`bun run build` 执行类型检查并构建生产前端。需要分别启动开发进程时可使用 `bun run dev:api` 和 `bun run dev:web`。[Elysia 文档](https://elysiajs.com/at-glance)

<details>
<summary>《雾岛来信》的示例美术与生成提示词</summary>

示例美术由内置 ImageGen 预先制作，随仓库分发，首次试玩可以直接加载。站台、值班室和海堤分别位于 [platform.webp](apps/web/public/art/platform.webp)、[archive.webp](apps/web/public/art/archive.webp) 和 [coast.webp](apps/web/public/art/coast.webp)。[星野澪的头像](apps/web/public/art/mio.webp) 裁自站台画面。[车站夜景](apps/web/public/art/platform-night.webp) 以站台原画为参考，通过内置 ImageGen 重新布光。其编辑提示词为：

> Edit only the time and lighting of this exact original visual novel CG to deep blue night, the same view a few hours later. Same wide panoramic framing, station, young woman, expression, clothes, envelope, perspective and drawing style. Replace the setting sun with a starry indigo sky and a slender waxing moon over the dark sea. Distant windows sparkle and amber platform lamps reflect in the wet track; soft cool moonlight keeps her face and hair readable. No text, no graphics, no borders.

三个原始生成提示词如下。

**站台**

> Use case: illustration-story. Original high quality Japanese visual novel event CG, ultrawide cinematic landscape 2.35:1. A quiet rural seaside Japanese train platform after a summer rain at twilight, intricate high craftsmanship hand-painted 2D anime background with rich painterly texture, dramatic composition. On the right half of frame a young adult woman with long windblown pale lavender silver hair, lilac eyes and a dark navy sailor-collar jacket with a burgundy ribbon stands in three-quarter profile, looking back towards viewer, holding a cream envelope on her chest. Hair tips blow left, she is naturally integrated in environment, medium close-up waist up, face centered at x=66%, y=33%, entire top of head visible. Platform roof across top right and amber glowing vintage overhead lamps, dark teal girders; on the left broad painterly lavender and apricot sunset sky with blue mountains, diagonal receding wet train tracks with pale pink glints, distant warm station fixtures; indigo-violet shadows, botanical silhouettes. Atmospheric film grain, precise fine ink linework, luminous lavender-pink clouds, bold dark foreground. Emotion: a chance meeting and wistful mystery. Full bleed widescreen illustrated scene, no borders, zero typography, no signs or readable text, no logos, no UI.

**值班室**

> Widescreen 2.35:1 cinematic illustration. An empty old wooden coastal Japanese stationmaster's room in late blue twilight. Open window frames violet sea beyond hydrangeas; green metal signal lamp, timeworn brass instrument, old letters on dark oak counter and shelves of pigeonhole mailboxes. One amber lamp glows softly, purple twilight gradually fades to ultramarine and indigo, gentle rose highlights. Evocative handpainted original Japanese visual novel background, exquisite precise ink lines and painterly shapes, 2D anime art. Wide landscape composition. No people, no text, no UI, no lettering.

**海堤**

> Widescreen 2.35:1 cinematic hand-painted background for an original Japanese visual novel. A quiet summer island seawall looking along a wet path towards a small solitary lighthouse and a vast violet-blue evening sea, at dusk after a rainstorm. On the right foreground white hydrangeas and wet grasses. Dramatic massive lavender and apricot clouds catch the last light. Subtle electric wires cross top of picture entering from left. Indigos, luminous painterly periwinkle, blue and rose with golden sunset horizon. Fine intricately detailed Japanese anime background, beautiful classic painted film background. No people, text or interface.

**分层立绘**

值班室和海岸使用内置 ImageGen 生成的两张透明 WebP。[星野澪](apps/web/public/art/mio-standing.webp) · [桐生站长](apps/web/public/art/keeper-standing.webp)

> Use the supplied reference for the identity and art style of Mio. Make a polished Japanese visual novel standing character sprite of this same silver-lavender-haired young adult woman in a navy sailor-collar jacket, crimson ribbon and dark pleated skirt, gently holding a sealed cream envelope at chest height. Looking slightly towards the right. Show all of head, hair, arms, both hands and body down to mid thigh. Fine anime ink lines, layered cool violet and warm neutral shading. Tall portrait composition closely fitting the figure. Real alpha transparency around the entire figure, no visible background, no text, no frame, no cast shadow.

> Create one transparent standing character sprite for an original quiet Japanese coastal railway visual novel. A kind middle-aged Japanese male stationmaster with short dark hair, thin round glasses, a weathered navy peaked railway cap with brass insignia, neat slate-blue uniform jacket and a cream shirt, holding an open letter ledger with both hands. Head turned slightly left as if talking to a visitor. Fine restrained Japanese anime linework, painterly light and subtle lilac dusk reflections, fully readable face. Tall portrait composition from entire head to mid thigh, fully inside frame, exact transparent alpha around character. No background, text, pedestal or cast shadow.

**雨衣与差分**

以下文件由内置 ImageGen 依据原立绘生成，已保留透明通道。[制服微笑](apps/web/public/art/mio-smile.webp) · [雨后外套](apps/web/public/art/mio-raincoat.webp) · [雨衣微笑](apps/web/public/art/mio-raincoat-smile.webp)

> Edit this exact transparent Japanese visual novel sprite for a facial expression difference. Change only Mio's expression to a clearly happy, relieved smile: both eyes gently closed in smiling arcs, soft raised cheeks and a visibly smiling mouth. Match the reference character silhouette, height, camera, pose, hands and letter, hairstyle and every part of her navy uniform. Use exactly the same portrait framing, no additional props. True transparent background, no text, no frame.

> Create an alternate costume for this exact transparent Japanese visual novel sprite. Mio now wears a warm butter-yellow hooded raincoat over her navy uniform, hood down behind her shoulders, navy skirt visible below. Keep the exact silver-lilac hair, face, soft neutral expression, pose, hands holding the envelope, full head-to-mid-thigh framing, anime drawing style and scale. True transparent background around the figure, no umbrella, scenery, lettering or cast shadow.

> Create the matching expression variant for this exact transparent character sprite. Change only her facial expression: give Mio a bright, warm relieved smile, eyes gently closed and cheeks raised as she finally meets the person carrying her letter. Preserve her yellow raincoat, the hands and envelope, body pose, full framing, silhouette, hair, colors and scale. Use transparent alpha outside the figure. No text or background.

</details>
