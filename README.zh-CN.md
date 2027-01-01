# RP-Lite-Compat

[English](README.md) · 简体中文 · [日本語](README.ja.md)

RP-Lite-Compat 是轻量、自托管多媒体浏览器的 Full 数据库兼容版本，用清晰的分级路径展示 HTTP(S) 视频与音频。默认 Lite 目录通过 Cloudflare D1 绑定 `D1` 保存；当 `VER=full` 时，兼容目录通过独立的只读绑定 `DB` 读取。媒体数据始终留在原始来源。

> [!IMPORTANT]
> RP-Lite 不托管、筛选、审核或授权挂载内容。请仅用于你拥有权利或已获授权分发的内容。每个实例的部署者需对该实例、目录及其使用方式负责。内置免责声明只在首页显示。

## 项目设计

RP-Lite-Compat 明确分离 Lite 与 Full 两套数据访问路径：

- **Lite 目录使用 `D1`。** 可写的 Lite 目录通过默认绑定 `D1` 保存在 `rp_lite_catalog` 表中。项目不支持 Workers KV，也没有 KV 绑定、读取、写入、回退或迁移逻辑。
- **Full 兼容只读 `DB`。** 当 `VER=full` 时，通过独立绑定 `DB` 读取现有 Full 数据库中的 `rp_pseudo_links`。本版本不会创建、修改、迁移或写入 Full 目录表，也不会通过 `D1` 访问 Full 目录。
- **只支持视频和音频。** HTML、图片、文本及其他挂载类型不受支持，也不会由目录层展示。
- **媒体仍由来源提供。** 挂载只保存 URL 和路由信息，不会把媒体复制进 D1 或 R2。
- **访客自行获取大小。** Worker 通过 `sizeUrl` 告诉浏览器原始媒体地址；浏览器使用 `HEAD` 获取大小，必要时回退到单字节 `Range` 请求。RP-Lite 不保存文件大小，也不会在创建挂载时请求媒体元数据。

首次访问默认 Lite 目录时，应用会在 `D1` 中自动初始化以下表：

```sql
CREATE TABLE IF NOT EXISTS rp_lite_catalog (
  id TEXT PRIMARY KEY,
  folder TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('video', 'audio')),
  subtitle_url TEXT,
  subtitle_urls TEXT NOT NULL DEFAULT '[]',
  force_movi INTEGER NOT NULL DEFAULT 0 CHECK (force_movi IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (folder, name)
);
```

## 功能

- 目录浏览、全分支搜索、响应式桌面/移动端布局、直接下载和多语言界面。
- MP4 默认使用浏览器原生 HTML5 播放器；其他视频格式默认使用 Movi。勾选 **H5 / Movi** 后，包括 MP4 在内的视频都会强制使用 Movi。
- 音频使用独立圆形唱片卡片：优先读取内嵌封面，缺失时显示主题化固定回退；左侧显示圆形封面，右侧显示标题，下方同步展示最多三轨 LRC。三条歌词按主、次先、再先顺序同时显示且字号递减；音频卡片不显示媒体路径，也不会创建额外黑色舞台。
- 视频按路径把播放进度保存在浏览器 Cookie 中，并在下次访问时恢复。音频完全不读写进度 Cookie，因此不会因进度逻辑报错。
- 有播放进度的视频会以浅灰背景和黑色/深色文字显示为已播放状态。
- 每条目录记录可保存最多三个有序字幕/LRC 地址（主、次先、再先），并通过 `/api/public/sub` 的 `track=0|1|2` 转发；音频会同时解析并显示三轨同步 LRC/时间轴歌词，视频当前仅使用主字幕（`track=0`）作为字幕叠加层。ASS/SSA 使用 JASSUB，其余字幕使用 WebVTT 回退。
- 媒体代理由 `Proxy` 控制，默认 `false`。启用后，视频、音频和下载走 Worker 流式端点；字幕转发不受该开关影响。
- `T`、`LT`、`I` 分别控制网页标题、访客页面文字和网页图标。
- 支持暗色（`Moon=sky`）与亮色（`Moon=gone`）主题，两者路径文字均使用 `#FA8072`。
- 自动选择英语、简体中文、日语或繁体中文。

## 技术栈

| 层级 | 实现 |
| --- | --- |
| 应用 | Astro 7，服务端输出 |
| 运行环境 | Cloudflare Workers / 本地 Wrangler |
| 元数据 | Cloudflare D1：`D1` 保存可写 Lite 目录，`DB` 只读兼容 Full 目录 |
| 播放器 | 原生 HTML5 视频/音频、Movi、JASSUB |
| 验证 | TypeScript、Astro Check、Miniflare 冒烟测试 |

## 环境要求

### 部署环境

- Cloudflare 账号，并已完成 Wrangler 登录。
- 默认 D1 数据库，通常命名为 `rp-lite`，并以 `D1` 为绑定名连接到 Worker，用于 Lite 目录。
- 使用 `VER=full` 时，还需将一个现有 Full 兼容 D1 数据库绑定为 `DB`。模板使用 `re-play`，请确认数据库名称与 `database_id` 和你的实际数据库一致。
- 生产环境必须设置 Cloudflare Secret `P`，用于管理员登录。

### 本地环境

- Node.js **24 LTS**
- npm
- 仅在克隆或管理源码时需要 Git
- 无需在本机安装数据库。本地 D1 数据保存在 `.wrangler/state`。

Wrangler/workerd 依赖原生二进制。受支持的 Windows、macOS 以及主流 x86_64/arm64 Linux 通常可用；Termux 是否可运行取决于 Android 版本、CPU 架构以及是否有兼容的 workerd 构建，因此不能保证所有设备都能启动。

## 本地运行

本地预览统一使用固定密码 `master-users`。该密码只用于开发预览，不能作为生产密码。

### Windows

在项目目录打开 PowerShell：

```powershell
.\Run-Local.cmd
```

`Run-Local.cmd` 会检测 Node.js、npm、Astro 和 Wrangler；缺少必要依赖时仅通过 `npm ci --omit=dev` 安装生产依赖，并单独安装固定版本的本地 Wrangler 运行时，不安装开发/测试专用依赖，随后在 <http://127.0.0.1:12423> 启动 RP-Lite。

原有的 `Local.cmd` 也保留，用于开发环境预览。它会检查依赖，使用默认端口 `12067`，并以同一密码启动：

```powershell
.\Local.cmd
```

### Linux

先通过发行版支持的方式安装 Node.js 24 LTS 和 npm，然后运行：

```sh
cd /path/to/RP-Lite
npm ci --include=dev
RP_HTTP_PORT=12423 npm run local
```

访问 <http://127.0.0.1:12423>，按 `Ctrl+C` 停止服务。

### Termux

```sh
pkg update
pkg install nodejs-lts git
cd /path/to/RP-Lite
npm ci --include=dev
RP_HTTP_PORT=12423 npm run local
```

如果 workerd 无法启动，请先更新 Termux 软件包并确认 CPU 架构受支持。设备不支持该原生运行时的情况下，应改用其他本地 Node/Workers 环境。

### 本地数据与端口

- `Local.cmd`：开发预览，默认 `127.0.0.1:12067`。
- `Run-Local.cmd`：自动检测依赖，固定使用 `127.0.0.1:12423`。
- `npm run local`：构建应用、注入 `P=master-users` 并启动 Wrangler。
- 本地 D1 状态目录：`.wrangler/state`。默认 Lite 目录使用 `D1`，Full 兼容目录使用独立的 `DB` 绑定。
- 如果本地库为空，RP-Lite 会在首次使用目录时自动创建 `rp_lite_catalog`。

## 部署到 Cloudflare

1. 使用 Wrangler 登录 Cloudflare。
2. 创建或选择名为 `rp-lite` 的 D1 数据库，作为默认 Lite 目录。
3. 确认 `wrangler.toml` 中以 `D1` 为绑定名连接该数据库。
4. 使用 `VER=full` 时，将现有 Full 兼容数据库绑定为 `DB`，并确认其 `database_name` 与 `database_id`。
5. 检查 `[vars]`，尤其是 `VER`、`Proxy`、`T`、`LT`、`I` 和 `Moon`。
6. 执行：

```sh
npm ci --include=dev
npm run cf:deploy
```

`npm run cf:deploy` 会构建项目，生成或复用包含字母和数字的 8 位生产密码，写入 Cloudflare Secret `P`，然后部署 Worker。本地副本保存在 `.wrangler/production-password`；请妥善保密和备份，若泄露或遗失应轮换 Secret。生产环境没有 `P` 时无法登录管理页。

Worker 名称为 `rp-lite`。默认 Lite 数据库通常为 `rp-lite`，绑定名为 `D1`；`VER=full` 时还必须配置指向 Full 数据库的 `DB` 绑定。Cloudflare 账户及套餐对请求体、Worker CPU/内存、子请求、响应时间和流式传输的限制仍然适用。

## 配置变量

`wrangler.toml` 中定义以下变量：

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `Proxy` | `false` | 仅接受大小写不敏感的 `true` 或 `false`。`false` 时视频和音频直接使用上游 URL；`true` 时播放和下载通过 Worker 端点代理。字幕转发不受此值控制。 |
| `T` | `Lite` | 网页标题。 |
| `LT` | `Lite` | 访客页顶部及设置页品牌文字。 |
| `I` | `/favicon.png` | 网页图标路径或 URL。 |
| `Moon` | `sky` | `sky` 使用暗色主题，`gone` 使用亮色主题；两者路径文字均使用 `#FA8072`。 |
| `P` | 生产环境未设置 | 管理密码。本地启动器注入 `master-users`；生产使用自动生成的 Secret。 |
| `VER` | `lite` | `lite` 使用 `D1` 中的可写目录；`full` 从 `DB` 读取现有 Full 目录。 |
| `D1` | 必需绑定 | 默认的可写 Lite 目录存储，不存在 KV 回退。 |
| `DB` | `VER=full` 时必需 | 只读 Full 兼容目录；本版本不会初始化或写入该数据库。 |

示例：

```toml
[vars]
Proxy = "false"
T = "我的媒体库"
LT = "媒体库"
I = "/favicon.png"
Moon = "sky"
```

## 添加挂载

1. 打开 `/setting` 并登录。
2. 输入文件名和可选的子目录。
3. 输入公开的 HTTP(S) 媒体地址。
4. 可额外填写最多三个有序字幕/LRC 地址（主、次先、再先）；音频会显示全部三轨，视频仅使用主字幕。视频可按需勾选 **H5 / Movi**。
5. 提交后在访客页面打开生成的路径。

| 字段 | 示例 |
| --- | --- |
| 文件名 | `episode-01.mkv` |
| 子目录 | `Series/Season 1` |
| 媒体地址 | `https://media.example.com/episode-01.mkv` |
| 字幕 / LRC 地址 | 最多三个有序地址；音频显示全部三轨，视频仅使用主字幕 |
| H5 / Movi | 仅需要强制 Movi 播放时勾选 |

对应的访客地址为 `/Series/Season%201/episode-01.mkv`。对相同目录和文件名再次提交会更新该目录记录。`api`、`_astro`、`admin`、`setting` 等保留根路径不能用于挂载。

## 播放与公开 API

`Proxy=false` 时条目使用上游媒体 URL；`Proxy=true` 时 RP-Lite 选择内部流式端点：

| 路由 | 用途 |
| --- | --- |
| `/api/v2/video/...` | 代理原生/MP4 风格视频。 |
| `/api/v5/video/...` | 代理 Movi 视频，用于非 MP4 媒体及勾选 H5/Movi 的视频。 |
| `/api/v2/voice/...` | 代理音频。 |
| `/api/public/download/...` | 开启代理后的下载路径。 |
| `/api/public/sub?path=...&track=0\|1\|2` | 无论 `Proxy` 为何值都转发选定的有序字幕/LRC 轨道。 |
| `/api/public/list` | 目录与全分支搜索数据。 |
| `/api/public/item` | 单个公开条目描述。 |
| `/api/public/locale` | 界面翻译。 |
| `/api/public/geo` | 按国家推断语言的回退接口。 |
| `/api/public/font/*` | 字幕字体资源。 |

公开条目响应中的 `sizeUrl` 始终是原始媒体 URL，即使播放已开启代理也是如此。Worker 只告诉访客从哪里获取大小，实际请求由访客浏览器完成。

字幕由 Worker 访问上游，并验证 URL 与重定向。`track=0`、`track=1`、`track=2` 分别对应主、次先、再先字幕；音频会请求全部三轨以同步显示 LRC，视频仅请求 `track=0`。`Proxy` 只影响视频和音频播放/下载，不影响字幕转发。

## 访客端行为

- **大小：** 浏览器最多同时探测 4 个来源，并缓存相同地址的结果。若上游因 CORS、HEAD 或 Range 限制无法提供大小，则显示 `—`。
- **播放进度：** 仅视频按路径保存在当前浏览器/域名的 Cookie 中，音频完全不参与。存在播放进度的视频会显示为已播放样式。
- **免责声明：** 只在默认首页显示免责声明与权利通知；目录页、媒体页和设置页不会重复显示。
- **语言：** 优先使用已保存偏好；其次使用浏览器语言；最后通过 `/api/public/geo` 按国家回退。支持英语、简体中文、日语和繁体中文。
- **主题：** `Moon=sky` 为暗色主题，`Moon=gone` 为亮色主题；两者路径文字均为 `#FA8072`。音频卡片不创建额外黑色舞台，也不在播放器下方重复显示标题、类型、大小或路径。

## 限制与安全

- RP-Lite 不对 JSON 请求体、媒体 URL 长度或字幕 URL 长度设置应用层限制；Cloudflare 平台限制仍然适用。
- 不支持 HTML 和描述内容挂载。本版本不使用旧数据中的 HTML/描述字段。
- 管理表单限制文件名最长 180 个字符、目录最长 1,000 个字符；搜索词最长 100 个字符，全分支搜索结果最多 300 条。
- 上游字幕响应有 10 MiB 安全上限；媒体流没有 RP-Lite 自设的字节上限。
- `/api/public/sub` 及其他公开路由没有预配置 Cloudflare 速率限制。如需防滥用，请在 Cloudflare 边缘自行添加规则。
- 管理登录使用 HMAC-SHA256 签名的 HTTP-only Cookie，有效期 2 小时（`Max-Age=7200`），设置 `SameSite=Lax`，HTTPS 下附加 `Secure`。修改类请求在存在 `Origin` 时校验同源。
- 公开媒体 URL 只允许 HTTP(S)，并拒绝账号密码、localhost/内网、云元数据地址及不安全的重定向目标。
- URL 校验基于主机名/IP，不会在每次出站请求前解析并验证所有 DNS 结果。若需要防御 DNS rebinding，应增加出站网络控制。
- 代理模式面向个人部署场景，不是 CDN、DRM 或访问控制系统。上游 CORS、认证、Range、可用性与带宽策略仍然限制播放。
- 不要在生产环境使用 `P=master-users`，请使用自动生成并写入 Secret 的生产密码。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm run local` | 构建、注入 `master-users`，在 `RP_HTTP_PORT`（默认 `12067`）启动本地 Worker。 |
| `npm run dev` | 构建并运行开发 Worker 流程。 |
| `npm run build` | 执行 Astro/TypeScript 检查并构建 Cloudflare 产物。 |
| `npm test` | 运行认证、`D1`/`DB` 隔离、代理、字幕、大小和国际化冒烟测试。 |
| `npm run preview` | 使用 `P=master-users` 启动已构建的 Worker。 |
| `npm run cf:deploy` | 构建、生成/复用生产密码、写入 Secret `P` 并部署。 |

修改代码后请执行 `npm run build` 和 `npm test`。

## 项目结构

```text
src/
  components/Browser.astro       浏览器、播放器、大小探测与进度界面
  layouts/SiteShell.astro        公共外壳、品牌、主题与首页免责声明
  lib/catalog.ts                 Lite `D1` 与 Full 兼容 `DB` 目录投影
  lib/cloudflare.ts              Worker 变量与绑定
  lib/upstream.ts                公开 URL 校验与安全请求
  lib/locales.ts                 语言检测与界面文案
  pages/index.astro              访客首页
  pages/[...path].astro          虚拟目录与媒体页面
  pages/setting.astro            管理页
  pages/api/                     管理、公开与代理接口
scripts/local.mjs                本地启动脚本
scripts/deploy.mjs               生产密码与部署辅助脚本
scripts/smoke-test.mjs           集成冒烟测试
public/                          图标与字幕字体资源
wrangler.toml                    Worker、变量与 D1 双绑定（`D1`、`DB`）
```

## 测试

冒烟测试会验证绑定边界：Full 测试夹具只写入 `DB`，所有 Full 请求都不会触碰默认 `D1`，并确认旧 Full 表结构与记录保持只读。测试还覆盖认证、2 小时 Cookie、代理模式、v2/v5 路由、字幕、三轨字幕/LRC 路由、访客大小地址、语言选择及免责声明仅在首页显示。

版本边界很明确：默认 Lite 目录通过 `D1` 可写；现有 Full 数据库通过 `DB` 只读，RP-Lite-Compat 不能写入 Full 数据库。

## 许可证

[MIT License](LICENSE)，Copyright (c) 2026 lircia。
