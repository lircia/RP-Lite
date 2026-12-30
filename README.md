# RP Lite

English · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

RP Lite is a lightweight, self-hosted media browser and virtual mount manager built with Astro and Cloudflare Workers. It maps externally hosted HTTP(S) video, audio, and HTML content to clean, folder-style paths on your own domain. The metadata catalog is stored in Cloudflare D1; media files remain at their upstream URLs.

> [!IMPORTANT]
> RP Lite does not host, select, or license the content you mount. Use it only with media and HTML that you own or are authorized to distribute. The operator of each deployment is responsible for how that deployment is used.

## Features

- **D1-only storage:** mount metadata is stored in Cloudflare D1. Workers KV is not supported and there is no automatic KV fallback or migration.
- **Virtual mounts:** expose external media at URLs such as `/Series/Season 1/episode-01.mp4`; folders are inferred from mount paths.
- **Media browser:** folder navigation, branch-wide search, metadata, file sizes, and direct downloads.
- **Automatic file sizes:** when a media mount is created or updated, RP Lite probes the upstream size with `HEAD` and falls back to a one-byte ranged `GET` when needed. Successful results are written to the D1 `size` column.
- **Adaptive playback:** MP4 uses the browser's native HTML5 player, other video formats use Movi, and audio uses the native HTML5 audio player.
- **External subtitles:** attach a subtitle URL to a video. ASS/SSA styling is rendered with JASSUB where supported, with a WebVTT fallback.
- **HTML embeds:** mount trusted HTML in a sandboxed iframe.
- **Admin panel:** password-protected management at `/setting`, backed by D1.
- **Two operating modes:** writable `lite` mode and read-only `full` mode for an existing catalog.
- **Optional media proxying:** `Proxy=false` (the default) uses the inserted upstream URLs directly for video/audio playback and downloads. Set `Proxy=true` to route those media transfers through Worker endpoints. Subtitle URLs are always fetched through `/api/public/sub`, regardless of `Proxy`; the browser then normalizes and renders the subtitle text.
- **Site branding variables:** `T` sets the page title, `LT` sets the visitor-facing brand text, and `I` sets the favicon.
- **Localized UI:** English, Simplified Chinese, Japanese, and Traditional Chinese, with responsive desktop and mobile layouts.

## Technology

| Layer | Implementation |
| --- | --- |
| Framework | Astro 7 server output |
| Runtime | Cloudflare Workers |
| Persistent storage | Cloudflare D1 only; no KV binding is used |
| Players | Native HTML5, Movi, JASSUB |
| Validation | TypeScript, Astro Check, Miniflare smoke tests |

## Requirements

- Node.js **24 LTS**
- npm
- A Cloudflare account for deployment
- A Cloudflare D1 database

## Quick start

Run from the project directory:

```sh
npm ci
npm run local
```

On Windows, you can instead double-click [Local.cmd](Local.cmd). The launcher installs dependencies if needed, builds the application, and starts Wrangler on:

- Home: <http://127.0.0.1:12067>
- Admin: <http://127.0.0.1:12067/setting>

The first local password is `master-users` unless `P` has been set. Press `Ctrl+C` to stop the server. Local D1 state is kept under `.wrangler/state`.

## Add a mount

1. Open `/setting` and sign in.
2. Choose **Media** or **HTML**.
3. Enter the public file name and an optional subfolder.
4. For media, provide an HTTP(S) source URL. For video, you can also provide a subtitle URL.
5. For HTML, paste the HTML content.
6. Submit the form and open the generated path from the home page.

| Field | Example |
| --- | --- |
| Type | Media |
| Name | `episode-01.mkv` |
| Subfolder | `Series/Season 1` |
| Media URL | `https://media.example.com/episode-01.mkv` |
| Subtitle URL | `https://media.example.com/episode-01.ass` |

The public path becomes `/Series/Season 1/episode-01.mkv`. Adding another item with the same path updates that mount.

Video/audio type and player selection are inferred from the file extension, with the source URL used as a fallback. MP4 uses the native player; other video extensions use Movi. Actual codec support still depends on the browser and the media stream.

### File sizes

The database stores the upstream size as an integer number of bytes when the source reports `Content-Length` or `Content-Range`. The probe has a short timeout and never prevents a mount from being created. If the size cannot be determined, the visitor page shows a dash. The visitor browser no longer performs a separate size probe for every file.

For an existing Lite database, RP Lite checks the `rp_pseudo_links` table and adds the `size` column automatically when it is missing. Full mode can read older tables that do not have a `size` column; those entries simply have no stored size.

## Configuration

Configuration can be supplied through Cloudflare bindings, `wrangler.toml`, `.dev.vars`, or `.env`.

| Name | Type | Required | Default | Purpose |
| --- | --- | --- | --- | --- |
| `D1` | D1 binding | Yes | None | The only supported metadata store. If the binding is missing, storage operations fail instead of falling back to KV. |
| `P` | Worker secret | Yes in production | `master-users` | Shared admin password. Replace the fallback before exposing the site. |
| `VER` | Worker variable | No | `lite` | `lite` enables management; `full` makes an existing D1 catalog read-only. |
| `Proxy` | Worker variable | No | `false` | Controls Worker proxying for video and audio playback and downloads. It does not disable subtitle forwarding. Only `true` and `false` are accepted, case-insensitively. |
| `T` | Worker variable | No | `Lite` | HTML document title used by visitor and settings pages. |
| `LT` | Worker variable | No | `Lite` | Visitor-facing brand text in the top bar and settings header. |
| `I` | Worker variable | No | `/favicon.png` | Favicon URL/path. |

A local override file can look like this:

```dotenv
P=replace-with-a-long-random-password
VER=lite
Proxy=false
T=RP Lite
LT=Lite
I=/favicon.png
```

`npm run local` loads `.env` and `.dev.vars`. Both files are ignored by Git and should never contain committed credentials.

### Proxy behavior

When `Proxy=false`, the public playback URL and download URL are the inserted upstream URL. The video/audio proxy routes return `403`, and no video or audio bytes pass through the Worker.

When `Proxy=true`, generated playback URLs use `/api/v2/video/*`, `/api/v5/video/*`, or `/api/v2/voice/*`, and downloads use `/api/public/download/*`. This is useful when the upstream requires the Worker to forward range requests, redirects, or response headers. The upstream service must still be reachable from Cloudflare.

Subtitle text is always retrieved through `/api/public/sub`, so subtitle playback continues to work when `Proxy=false`. The browser normalizes the returned ASS/WebVTT text before rendering it.

## Storage modes

### Lite mode

Set `VER=lite` or leave `VER` unset. This is the normal management mode.

- Reads and writes the `rp_pseudo_links` table in D1.
- Creates the table automatically when it is first accessed.
- Adds a missing `size` column to older Lite tables without manual SQL.
- Supports adding, updating, and deleting video, audio, and HTML mounts.
- Does not read or write Workers KV.

### Full mode

Set `VER=full` to expose an existing catalog read-only.

- Lists and serves video and audio entries from D1.
- Rejects create, update, and delete requests.
- Does not initialize or alter the database schema.
- Works with legacy Full tables that do not contain a `size` column; size display is then omitted.
- Does not enumerate or migrate KV-backed mounts. A KV dataset is not read by RP Lite.

Set `VER` in the Cloudflare dashboard, in `[vars]` in `wrangler.toml`, or in `.dev.vars` for local testing.

## Disclaimer visibility

The disclaimer and rights notice is rendered only on the default home page (`/`). Virtual folders, media pages, HTML pages, and `/setting` do not render the footer. This keeps the notice available where visitors enter the site without repeating it on every child page.

The Simplified Chinese notice uses the following wording:

> 网站管理者或许将在收到通知后核实，并在适当情况下移除相关条目或停止提供访问。
>
> 本站使用公共仓库提供的模板独立搭建。

The English and Japanese interfaces contain equivalent translations.

## Deploy to Cloudflare

1. Install dependencies and sign in:

   ```sh
   npm ci
   npx wrangler login
   ```

2. Create the D1 database:

   ```sh
   npx wrangler d1 create re-play
   ```

3. Add the returned database ID to `wrangler.toml` while keeping the binding name as `D1`. A complete configuration looks like this:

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

   Do not add a KV namespace binding. RP Lite does not require or use one.

4. Build and deploy:

   ```sh
   npm run cf:deploy
   ```

5. Set the admin password secret and restart or redeploy the Worker if the platform requests it:

   ```sh
   npx wrangler secret put P
   ```

6. Open `https://<your-worker-domain>/setting`, sign in, and verify that a mount can be created.

> [!CAUTION]
> Never expose a public deployment with the default password. Use a long, unique value for `P`, enable HTTPS, and rotate the secret if it may have leaked.

## Routes

| Route | Description |
| --- | --- |
| `/` | Root media browser and the only page that shows the disclaimer |
| `/<virtual-path>` | Virtual folder, media page, or mounted HTML page |
| `/setting` | Admin login and mount management |
| `/api/v2/video/*` | Native MP4 playback proxy; requires `Proxy=true` |
| `/api/v5/video/*` | Movi-backed video playback proxy; requires `Proxy=true` |
| `/api/v2/voice/*` | Audio playback proxy; requires `Proxy=true` |
| `/api/public/download/*` | Download proxy; requires `Proxy=true` |
| `/api/public/list` | Internal folder and search API |
| `/api/public/item` | Internal item lookup API |
| `/api/public/sub` | Subtitle retrieval and normalization; available in both proxy modes |

When `Proxy=false`, the four playback/download proxy routes return `403`. The internal JSON lookup and subtitle routes remain available for the browser UI.

The first path segment of a mount cannot use these reserved names: `api`, `_astro`, `favicon.png`, `admin`, `table`, `setting`, `re`, `local`, `tree`, or `setup`.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run local` | Build and start the local Worker at `127.0.0.1:12067` |
| `npm run dev` | Build and start the development Worker |
| `npm run build` | Run Astro/TypeScript checks and build the Cloudflare output |
| `npm test` | Run Lite, proxy-enabled, and Full smoke tests against the built output |
| `npm run preview` | Start Wrangler from the built configuration |
| `npm run cf:deploy` | Build and deploy with Wrangler |

Run `npm run build && npm test` after changes. The smoke suite uses isolated local D1 databases and verifies both proxy modes plus Full-mode compatibility.

## Project structure

```text
src/
  components/Browser.astro       Media browser, players, and size rendering
  layouts/SiteShell.astro        Shared shell, title/icon, and root disclaimer
  lib/                           D1 access, mounts, proxy, subtitles, i18n
  pages/index.astro              Root browser page
  pages/[...path].astro          Virtual folder and media routes
  pages/setting.astro            Admin UI
  pages/api/                     Admin, public, and playback APIs
public/                          Favicon and subtitle font assets
scripts/local.mjs                Local launcher
scripts/smoke-test.mjs           Lite, proxy, and Full integration smoke tests
wrangler.toml                    Worker, variables, and D1 configuration
```

## Security and limitations

- Admin authentication uses one shared password and an HTTP-only cookie. Use a strong `P`, serve the site over HTTPS, and do not reuse the password elsewhere.
- The Worker does not mirror media into R2 or D1. Availability, access controls, and bandwidth limits of the upstream source still apply.
- HTML content is placed in a sandboxed iframe, but mounted HTML can still execute scripts and submit forms inside that sandbox. Mount only trusted content.
- Playback compatibility depends on the browser, media container/codecs, upstream CORS/range behavior, and network conditions.
- A failed size probe only affects the displayed size; it does not block catalog creation or playback.
- With `Proxy=false`, the browser may be subject to the upstream source's CORS, range, and authentication policies for video and audio. Use `Proxy=true` when those media requests need to be forwarded through the Worker. Subtitles are forwarded through the Worker independently of `Proxy`.
- Proxy behavior is intended for normal personal deployments; it is not a CDN, a DRM system, or an access-control service for upstream media.
- There is no KV compatibility layer. Back up and migrate any old KV data separately if you are moving from an older deployment.

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 lircia.
