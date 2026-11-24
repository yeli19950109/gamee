# 本地开发与数据

星幕使用 Bun workspaces 管理 TypeScript monorepo。开发时同时运行 React 前端与 Elysia API。构建后由一个 Bun 进程提供页面、静态资源和 API。以下命令均在仓库根目录执行。

## 启动开发环境

项目声明的 Bun 版本为 **1.4.5**，SQLite 驱动随 Bun 提供。安装依赖后启动开发服务。

```sh
bun install --frozen-lockfile
bun run dev
```

打开 [游玩舞台](http://127.0.0.1:5173/) 或 [创作工作台](http://127.0.0.1:5173/studio)。首次使用时，后端会创建数据库并载入《雾岛来信》。每部作品也有独立的 `/play/作品ID` 和 `/studio/作品ID` 路径。

| 命令 | 用途 |
| --- | --- |
| `bun run dev:api` | 单独启动 Bun 后端并监听代码变更，默认绑定 `127.0.0.1:3001`。 |
| `bun run dev:web` | 单独启动 Vite，默认使用 `127.0.0.1:5173`，将 `/api` 代理到 `http://127.0.0.1:3001`。 |
| `bun run typecheck` | 检查工作区 TypeScript 类型。 |
| `bun run test` | 使用 Bun 测试运行器执行 `apps/server` 中的测试。模型和生图调用使用模拟服务验证。 |
| `bun run build` | 先执行类型检查，再将生产前端构建到 `apps/web/dist`。 |
| `bun run start` | 启动 Elysia API，同时提供已构建的生产前端。 |

要验证构建版，先停止占用 3001 端口的开发服务，然后运行以下命令。构建版的工作台地址为 [http://127.0.0.1:3001/studio](http://127.0.0.1:3001/studio)。

```sh
bun run build
bun run start
```

用 `HOST`、`PORT` 和 `DATA_DIR` 指定后端的监听地址、端口及数据目录。例如，以下命令使用单独的数据目录，在本机 3100 端口运行构建版。如果更改开发后端地址，还需要同步修改 `apps/web/vite.config.ts` 的 API 代理目标。

```sh
DATA_DIR=./local-test-data HOST=127.0.0.1 PORT=3100 bun run start
```

导入含有大量图片或 Live2D 模型的作品包时，如果收到 HTTP 413，说明上传请求超过容量限制。后端默认接受最大 128 MiB 的请求体。可按包大小设置 `LUMA_MAX_UPLOAD_MB` 并重启后端，例如 `LUMA_MAX_UPLOAD_MB=512 bun run start`。通过反向代理访问时，其上传上限也需要容纳该文件。

## 源码分布

| 路径 | 职责 |
| --- | --- |
| `apps/web/src` | React 工作台与独立舞台，包括素材编辑器、演出渲染、手机和模型设置。 |
| `apps/web/public/art` | 随应用发布的演示美术素材。 |
| `apps/server/src/app.ts` | Elysia 路由及输入验证，连接项目编辑、试玩、存读档、手机和 AI 操作。 |
| `apps/server/src/store.ts` | 通过 `bun:sqlite` 读写作品，使用事务和修订号避免慢请求覆盖较新的修改。 |
| `apps/server/src/ai.ts`、`author-agent.ts`、`images.ts` | 分别负责文本模型与结构化生成、AI 多步工具调用、HTTP 生图适配器。三者均位于 `apps/server/src`。 |
| `packages/shared/src` | 前后端共享的作品与存档类型，以及游戏时间、角色演出、对白框样式等解析逻辑。 |
| `apps/server/test` | 覆盖 API、SQLite 持久化、分支回溯、手机、导入和模型交互等行为的测试。 |
| `docs` | VitePress 使用与开发文档。 |

例如，要追踪一次玩家行动，可从 `Player.tsx` 的行动提交进入 `POST /api/projects/:id/play/advance`，再阅读服务端的 `play.ts`。命中固定分支时，引擎读取目标场景的对白。自由行动交给 `ai.ts` 生成下一回合。成功后，服务端把选择点与新进度一起写入 SQLite。模型和生图端点的能力要求见[模型与生图](/guide/models)。

## 数据保存在哪里

默认数据库是仓库根目录的 `data/studio.sqlite`。首次使用自定义 `DATA_DIR` 时也会在该目录创建 `studio.sqlite`。工作台中的修改、舞台中的行动以及命名存档都由本机 API 保存。

| 数据 | 存储位置 |
| --- | --- |
| 角色、世界书、场景、作品设置及当前试玩进度 | SQLite 的 `projects` 表。上传后嵌入作品的图片随作品保存。 |
| 手机私聊 | `phone_threads` 表，按作品、试玩会话和联系人区分。 |
| 路线节点、命名存档、归档中的内嵌 CG | `route_nodes`、`play_saves`、`route_cg_assets` 表。同一作品的多个快照可共用 CG 数据。 |
| 导入的 Live2D 模型包 | `live2d_assets` 表，保留包内文件及相对路径。 |
| 模型配置与通过设置面板保存的密钥 | SQLite 的 `settings` 表。因此备份中也包含这些配置和密钥。 |
| 最近使用的作品、浏览器中的翻页位置与自动演出偏好 | 当前浏览器的本地存储。命名存档另行记录保存时的对白页码。 |

### 备份与恢复

迁移单部作品时，在「我的作品」导出并导入作品包即可。要迁移所有作品以及模型配置，可备份整个数据库。[单部作品的导出与导入](/guide/studio#project-transfer)

1. 停止运行中的 Bun 后端。数据库使用 WAL 模式，停止服务后复制整个数据目录，可同时保留数据库及其配套文件。
2. 把实际使用的 `DATA_DIR`（默认 `data`）完整复制到备份位置。若作品通过 URL 引用外部图片或模型，请另行保留对应文件或维持原地址可访问。数据库保存的是这些素材的引用。
3. 恢复时将备份复制到目标机器上的独立目录。安装同一版本的项目并构建前端，然后让 `DATA_DIR` 指向那份目录。例如，目录是 `./restored-data` 时可执行以下命令。

```sh
DATA_DIR=./restored-data bun run start
```

打开工作台检查作品列表，再到舞台读取一个命名存档，核对白位置、手机会话与相册。

## 预览本文档

```sh
bun run docs:dev
```

文档开发服务默认使用 5174 端口。[打开文档预览](http://127.0.0.1:5174/)

要检查文档生产构建和导航链接，可运行以下命令。构建预览默认使用 4174 端口。

```sh
bun run docs:build
bun run docs:preview
```
