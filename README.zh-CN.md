# RP Lite

[English](README.md) · 简体中文 · [日本語](README.ja.md)

RP Lite 是一个基于 Astro 与 Cloudflare Workers 构建的轻量、自托管媒体浏览与虚拟挂载工具。它可以把外部 HTTP(S) 视频、音频和 HTML 内容映射到自有域名下的整洁目录路径。挂载元数据保存在 Cloudflare D1 中，媒体文件仍保留在上游 URL。

> [!IMPORTANT]
> RP Lite 不托管、筛选或授权你所挂载的内容。请仅使用自己拥有或已获授权传播的媒体与 HTML。每个部署实例的使用方式由部署者负责。

## 功能

- **仅使用 D1：** 挂载元数据保存在 Cloudflare D1 中。不支持 Workers KV，也不会自动回退或迁移 KV 数据。
- **虚拟挂载：** 将外部媒体映射为 `/Series/Season 1/episode-01.mp4` 这类公开路径，并根据挂载路径自动生成目录结构。
- **媒体浏览器：** 支持目录浏览、当前分支搜索、元数据显示、文件大小显示和直接下载。
- **自动记录文件大小：** 创建或更新媒体挂载时，RP Lite 会优先通过 `HEAD` 探测上游文件大小，必要时改用只请求一个字节的 `GET`。成功取得的大小会写入 D1 的 `size` 字段。
- **自适应播放：** MP4 使用浏览器原生 HTML5 播放器，其他视频格式使用 Movi，音频使用原生 HTML5 音频播放器。
- **外挂字幕：** 视频可绑定字幕 URL；在条件允许时使用 JASSUB 渲染 ASS/SSA 样式，并提供 WebVTT 兜底。
- **HTML 嵌入：** 在沙箱 iframe 中展示挂载的 HTML 内容。
- **管理后台：** 通过 `/setting` 使用密码登录并管理挂载，数据由 Cloudflare D1 持久化。
- **两种运行模式：** 可写的 `lite` 模式，以及用于现有媒体库的只读 `full` 模式。
- **媒体代理开关：** 默认 `Proxy=false`，视频和音频的播放、下载直接使用插入的上游 URL；设为 `Proxy=true` 后，这些媒体请求才会经过 Worker 代理。字幕无论 `Proxy` 取何值，都会通过 `/api/public/sub` 读取，再由浏览器规范化并渲染。
- **站点信息变量：** `T` 控制网页标题，`LT` 控制访客页面显示的文字，`I` 控制网页图标。
- **多语言界面：** 支持英语、简体中文、日语和繁体中文，并适配桌面端与移动端。

## 技术栈

| 层级 | 实现 |
| --- | --- |
| 应用框架 | Astro 7 服务端输出 |
| 运行环境 | Cloudflare Workers |
| 数据存储 | 仅 Cloudflare D1，不使用 KV 绑定 |
| 播放组件 | 原生 HTML5、Movi、JASSUB |
| 校验工具 | TypeScript、Astro Check、Miniflare 冒烟测试 |

## 环境要求

- Node.js **24 LTS**
- npm
- 部署时需要一个 Cloudflare 账号
- 一个 Cloudflare D1 数据库

## 本地启动

在项目目录中运行：

```sh
npm ci
npm run local
```

Windows 用户也可以直接双击 [Local.cmd](Local.cmd)。启动脚本会在需要时安装依赖、构建项目，然后启动 Wrangler：

- 首页：<http://127.0.0.1:12067>
- 管理后台：<http://127.0.0.1:12067/setting>

如果尚未设置 `P`，本地初始密码为 `master-users`。按 `Ctrl+C` 停止服务，本地 D1 数据保存在 `.wrangler/state`。

## 添加挂载

1. 打开 `/setting` 并登录。
2. 选择 **媒体** 或 **HTML**。
3. 填写公开文件名和可选的子目录。
4. 媒体条目需要 HTTP(S) 源地址；视频还可以填写字幕地址。
5. HTML 条目直接粘贴 HTML 内容。
6. 提交后即可从首页打开生成路径。

| 字段 | 示例 |
| --- | --- |
| 类型 | 媒体 |
| 文件名 | `episode-01.mkv` |
| 子目录 | `Series/Season 1` |
| 媒体地址 | `https://media.example.com/episode-01.mkv` |
| 字幕地址 | `https://media.example.com/episode-01.ass` |

公开路径为 `/Series/Season 1/episode-01.mkv`。再次添加相同路径会更新该挂载。

媒体类型和播放器依据文件扩展名判断，必要时回退到源 URL 的扩展名。MP4 使用原生播放器，其他视频扩展名使用 Movi；实际编解码兼容性仍取决于浏览器和媒体流。

### 文件大小

当上游返回 `Content-Length` 或 `Content-Range` 时，RP Lite 会把文件大小以字节整数写入数据库。探测设有短超时，失败不会阻止创建挂载；无法取得大小时，访客页面会显示短横线。访客浏览器不再为每个文件额外发起大小探测请求。

对于已有的 Lite 数据库，RP Lite 会检查 `rp_pseudo_links` 表，并在缺少 `size` 字段时自动补列。Full 模式也兼容没有 `size` 字段的旧表，只是这些条目不会显示大小。

## 配置项

配置可以通过 Cloudflare 绑定、`wrangler.toml`、`.dev.vars` 或 `.env` 提供。

| 名称 | 类型 | 是否必需 | 默认值 | 用途 |
| --- | --- | --- | --- | --- |
| `D1` | D1 绑定 | 是 | 无 | 唯一支持的元数据存储。缺少绑定时会报错，不会回退到 KV。 |
| `P` | Worker Secret | 生产环境必需 | `master-users` | 管理员共享密码。公开部署前必须替换默认值。 |
| `VER` | Worker 变量 | 否 | `lite` | `lite` 允许管理；`full` 将现有 D1 目录设为只读。 |
| `Proxy` | Worker 变量 | 否 | `false` | 控制是否通过 Worker 代理视频和音频的播放与下载，不影响字幕转发。只接受不区分大小写的 `true` 和 `false`。 |
| `T` | Worker 变量 | 否 | `Lite` | 访客页面和设置页面使用的 HTML 网页标题。 |
| `LT` | Worker 变量 | 否 | `Lite` | 访客页面顶栏和设置页页眉显示的品牌文字。 |
| `I` | Worker 变量 | 否 | `/favicon.png` | 网页图标 URL 或路径。 |

本地覆盖配置示例：

```dotenv
P=replace-with-a-long-random-password
VER=lite
Proxy=false
T=RP Lite
LT=Lite
I=/favicon.png
```

`npm run local` 会加载 `.env` 和 `.dev.vars`。这些文件已被 Git 忽略，请勿提交任何凭据。

### Proxy 行为

当 `Proxy=false` 时，公开播放地址和下载地址直接使用插入的上游 URL，视频/音频代理路由返回 `403`，视频和音频数据不会经过 Worker。

当 `Proxy=true` 时，播放地址会使用 `/api/v2/video/*`、`/api/v5/video/*` 或 `/api/v2/voice/*`，下载地址使用 `/api/public/download/*`。如果上游需要 Worker 转发 Range 请求、重定向或响应头，可使用此模式；上游服务仍必须能被 Cloudflare 访问。

字幕文本始终由 `/api/public/sub` 读取，因此即使 `Proxy=false`，字幕功能仍可使用；浏览器会将返回的 ASS/WebVTT 文本规范化后渲染。

## 存储模式

### Lite 模式

设置 `VER=lite` 或不设置 `VER`。这是正常的可管理模式。

- 从 D1 的 `rp_pseudo_links` 表读取并写入数据。
- 第一次访问时自动创建数据表。
- 旧 Lite 表缺少 `size` 字段时自动补列，无需手动 SQL。
- 支持新增、更新和删除视频、音频及 HTML 挂载。
- 不读取或写入 Workers KV。

### Full 模式

设置 `VER=full`，以只读方式展示已有 D1 目录。

- 只列出并通过 D1 提供视频和音频条目。
- 拒绝新增、更新和删除请求。
- 不初始化或修改数据库结构。
- 兼容没有 `size` 字段的旧 Full 表，此时不显示大小。
- 不枚举或迁移 KV 挂载；RP Lite 不会读取 KV 数据集。

`VER` 可以在 Cloudflare 控制台、`wrangler.toml` 的 `[vars]` 中设置，也可以在本地 `.dev.vars` 中覆盖。

## 免责声明显示范围

免责声明与权利通知只在默认首页（`/`）显示。虚拟目录、媒体页、HTML 页和 `/setting` 不显示该页脚。这样访客从首页进入站点时能看到通知，同时避免在每个子页面重复显示。

简体中文版本使用以下表述：

> 网站管理者或许将在收到通知后核实，并在适当情况下移除相关条目或停止提供访问。
>
> 本站使用公共仓库提供的模板独立搭建。

英语和日语界面使用对应的翻译文本。

## 部署到 Cloudflare

1. 安装依赖并登录：

   ```sh
   npm ci
   npx wrangler login
   ```

2. 创建 D1 数据库：

   ```sh
   npx wrangler d1 create re-play
   ```

3. 将命令返回的数据库 ID 写入 `wrangler.toml`，绑定名必须保持为 `D1`。完整配置示例如下：

   ```toml
   name = "rp"
   compatibility_date = "2026-11-10"
   keep_vars = true

   [vars]
   VER = "lite"
   Proxy = "false"
   T = "Lite"
   LT = "Lite"
   I = "/favicon.png"

   [[d1_databases]]
   binding = "D1"
   database_name = "re-play"
   database_id = "<DATABASE_ID>"
   ```

   不要添加 KV 命名空间绑定；RP Lite 不需要也不使用 KV。

4. 构建并部署：

   ```sh
   npm run cf:deploy
   ```

5. 设置管理员密码 Secret；如果平台要求，可重新部署或重启 Worker：

   ```sh
   npx wrangler secret put P
   ```

6. 打开 `https://<你的 Worker 域名>/setting`，登录并验证能否成功创建挂载。

> [!CAUTION]
> 不要在公开部署中使用默认密码。请为 `P` 设置足够长且唯一的值，启用 HTTPS，并在密码可能泄露时立即轮换。

## 路由

| 路由 | 说明 |
| --- | --- |
| `/` | 媒体库首页，也是唯一显示免责声明的页面 |
| `/<虚拟路径>` | 虚拟目录、媒体页面或已挂载的 HTML 页面 |
| `/setting` | 管理登录与挂载管理 |
| `/api/v2/video/*` | 原生 MP4 视频播放代理；需要 `Proxy=true` |
| `/api/v5/video/*` | Movi 视频播放代理；需要 `Proxy=true` |
| `/api/v2/voice/*` | 音频播放代理；需要 `Proxy=true` |
| `/api/public/download/*` | 下载代理；需要 `Proxy=true` |
| `/api/public/list` | 内部目录与搜索 API |
| `/api/public/item` | 内部条目查询 API |
| `/api/public/sub` | 字幕读取与规范化 API；两种代理模式均可用 |

当 `Proxy=false` 时，上述四个播放/下载代理路由返回 `403`；浏览器使用的内部 JSON 查询接口和字幕接口仍可使用。

挂载路径的第一个片段不能使用以下保留名称：`api`、`_astro`、`favicon.png`、`admin`、`table`、`setting`、`re`、`local`、`tree`、`setup`。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm run local` | 构建并在 `127.0.0.1:12067` 启动本地 Worker |
| `npm run dev` | 构建并启动开发 Worker |
| `npm run build` | 执行 Astro/TypeScript 检查并构建 Cloudflare 产物 |
| `npm test` | 针对构建产物运行 Lite、代理模式和 Full 模式冒烟测试 |
| `npm run preview` | 使用构建后的配置启动 Wrangler |
| `npm run cf:deploy` | 构建并部署到 Cloudflare |

修改代码后建议运行 `npm run build && npm test`。冒烟测试会使用隔离的本地 D1 数据库，验证两种代理模式和 Full 模式兼容性。

## 项目结构

```text
src/
  components/Browser.astro       媒体浏览器、播放器与大小显示
  layouts/SiteShell.astro        公共页面框架、标题/图标与首页免责声明
  lib/                           D1 访问、挂载、代理、字幕与多语言
  pages/index.astro              首页
  pages/[...path].astro          虚拟目录与媒体路由
  pages/setting.astro            管理界面
  pages/api/                     管理、公开查询与播放 API
public/                          网页图标与字幕字体资源
scripts/local.mjs                本地启动器
scripts/smoke-test.mjs           Lite、代理与 Full 集成冒烟测试
wrangler.toml                    Worker、变量与 D1 配置
```

## 安全与限制

- 管理端使用单一共享密码和 HTTP-only Cookie。请设置强密码 `P`，通过 HTTPS 提供服务，并避免在其他地方复用该密码。
- Worker 不会把媒体镜像到 R2 或 D1；上游源站的可用性、访问限制和带宽策略仍然有效。
- HTML 会放入沙箱 iframe，但其中的脚本和表单仍可在沙箱能力范围内运行。请只挂载可信内容。
- 播放兼容性取决于浏览器、媒体容器/编解码器、上游 CORS 与 Range 行为以及网络状况。
- 大小探测失败只会影响页面显示，不会阻止目录创建或播放。
- 当 `Proxy=false` 时，视频和音频的浏览器请求可能受到上游 CORS、Range 和鉴权策略限制；需要由 Worker 转发这些媒体请求时，请设置 `Proxy=true`。字幕独立于 `Proxy`，始终由 Worker 转发。
- 代理面向正常个人部署，并不是上游媒体的 CDN、DRM 或访问控制系统。
- 不存在 KV 兼容层。如果从旧部署迁移，请自行备份并迁移原有 KV 数据。

## 许可证

本项目采用 [MIT License](LICENSE)。Copyright (c) 2026 lircia。
