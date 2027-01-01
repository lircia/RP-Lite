# RP-Lite-Compat

English · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

RP-Lite-Compat is a compatibility edition of the lightweight, self-hosted media browser for HTTP(S) video and audio. The default Lite catalog is stored through the Cloudflare D1 binding `D1`; when `VER=full`, the compatibility catalog is read from the separate read-only D1 binding `DB`. Media bytes stay on their original sources.

> [!IMPORTANT]
> RP-Lite does not host, select, review, or license mounted media. Use it only for content you own or are authorized to distribute. Each deployment operator is responsible for that deployment, its catalog, and its use. The built-in disclaimer is shown on the home page only.

## Project design

RP-Lite-Compat keeps Lite and Full data access explicitly separated:

- **Lite catalog uses `D1`.** The writable Lite catalog is stored in `rp_lite_catalog` through the default `D1` binding. There is no Workers KV binding, read path, write path, fallback, or migration logic.
- **Full compatibility uses read-only `DB`.** With `VER=full`, existing Full rows are read from `rp_pseudo_links` through the separate `DB` binding. This edition never creates, alters, migrates, or writes Full catalog tables and never accesses the Full catalog through `D1`.
- **Video and audio only.** HTML, image, text, and other mount types are not supported and are not shown by the catalog layer.
- **Source-side media.** Mounts store URLs and routing metadata. RP-Lite never copies media into D1 or R2.
- **Visitor-side sizes.** The Worker returns the original source as `sizeUrl`; the visitor's browser requests the size with `HEAD` and falls back to a one-byte `Range` request when necessary. RP-Lite does not store file sizes and does not fetch media metadata while creating a mount.

The default Lite schema is initialized automatically in `D1` on first Lite catalog access:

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

## Features

- Folder-style navigation, branch-wide search, responsive desktop/mobile layouts, direct download links, and localized UI.
- MP4 video uses the browser's native HTML5 player. Other video formats use Movi by default. The **H5 / Movi** checkbox forces any video, including MP4, through Movi.
- Audio uses a dedicated circular record-card layout: embedded cover art when available (or a theme-aware fallback), the audio title on the right, and synchronized LRC lines below it. Up to three ordered tracks can appear together with progressively smaller type. The audio card does not expose the media path.
- Video playback progress is saved per path in browser cookies and restored on return visits. Audio never reads or writes progress cookies, so audio playback cannot fail because of progress handling.
- Videos with saved progress appear as played rows with a light-gray background and black/dark text.
- Each item can store up to three ordered subtitle/LRC URLs (primary, secondary, tertiary), fetched through `/api/public/sub?track=0|1|2`. Audio displays all three as synchronized LRC/line lyrics; video currently uses the primary track (`track=0`) for its subtitle overlay. ASS/SSA is rendered with JASSUB, while other subtitle formats use WebVTT fallback.
- Optional media proxying is controlled by `Proxy`, with `false` as the default. When enabled, video, audio, and proxied downloads use Worker streaming endpoints. Subtitle forwarding remains enabled independently.
- Home-only disclaimer and configurable branding through `T`, `LT`, and `I`.
- Dark (`Moon=sky`) and light (`Moon=gone`) themes. Both use `#FA8072` for navigation and path text.
- Automatic English, Simplified Chinese, Japanese, and Traditional Chinese selection.

## Technology

| Layer | Implementation |
| --- | --- |
| Application | Astro 7, server output |
| Runtime | Cloudflare Workers / local Wrangler |
| Metadata | Cloudflare D1: writable Lite catalog in `D1`; optional read-only Full catalog in `DB` |
| Players | Native HTML5 video/audio, Movi, JASSUB |
| Validation | TypeScript, Astro Check, Miniflare smoke tests |

## Requirements

### Deployment

- A Cloudflare account and Wrangler authentication.
- A default D1 database, normally named `rp-lite`, bound to the Worker as `D1` for the Lite catalog.
- For `VER=full`, an existing Full-compatible D1 database bound as `DB`. The template uses `re-play`; confirm that the name and `database_id` match your own database.
- `P` configured as a Cloudflare Secret for production admin access.

### Local development

- Node.js **24 LTS**
- npm
- Git only when cloning or managing the source repository
- No separately installed database server. Local D1 data is kept under `.wrangler/state`.

Wrangler/workerd ships native binaries. Local execution is most reliable on supported Windows, macOS, and mainstream x86_64/arm64 Linux environments. On Termux, Android version, CPU architecture, and the availability of a compatible workerd build can prevent startup; Termux support is therefore not guaranteed on every device.

## Run locally

Local preview uses the fixed password `master-users`. It is only a development default and must not be treated as a production password.

### Windows

From PowerShell in the project directory:

```powershell
.\Run-Local.cmd
```

`Run-Local.cmd` checks for Node.js, npm, Astro, and Wrangler. If required dependencies are missing, it installs production dependencies with `npm ci --omit=dev`, adds only the pinned local Wrangler runtime, and skips development/test-only packages; it then starts RP-Lite at <http://127.0.0.1:12423>.

For the development preview workflow, `Local.cmd` is also retained. It checks dependencies, uses the default local port `12067`, and starts the same password-protected build:

```powershell
.\Local.cmd
```

### Linux

Install Node.js 24 LTS and npm using your distribution's supported method, then run:

```sh
cd /path/to/RP-Lite
npm ci --include=dev
RP_HTTP_PORT=12423 npm run local
```

Open <http://127.0.0.1:12423>. Press `Ctrl+C` to stop the server.

### Termux

```sh
pkg update
pkg install nodejs-lts git
cd /path/to/RP-Lite
npm ci --include=dev
RP_HTTP_PORT=12423 npm run local
```

If workerd cannot start, confirm that the Termux packages are current and test on a supported CPU architecture. A different local Node/Workers environment may be required when the native runtime is unsupported by the device.

### Local data and ports

- `Local.cmd`: development preview, default `127.0.0.1:12067`.
- `Run-Local.cmd`: dependency-aware launcher, `127.0.0.1:12423`.
- `npm run local`: builds the app, provisions `P=master-users`, and starts Wrangler.
- Local D1 state: `.wrangler/state`. The default Lite catalog uses `D1`; Full compatibility uses the separate `DB` binding.
- If local storage starts empty, RP-Lite creates `rp_lite_catalog` when the catalog is first used.

## Deploy to Cloudflare

1. Authenticate Wrangler with your Cloudflare account.
2. Create or choose a D1 database named `rp-lite` for the default Lite catalog.
3. Confirm that `wrangler.toml` binds it as `D1`.
4. For `VER=full`, bind the existing Full-compatible database as `DB` and confirm its `database_name` and `database_id`.
5. Review `[vars]`, especially `VER`, `Proxy`, `T`, `LT`, `I`, and `Moon`.
6. Run:

```sh
npm ci --include=dev
npm run cf:deploy
```

`npm run cf:deploy` builds the project, generates or reuses an 8-character alphanumeric production password containing both letters and digits, writes it to Cloudflare Secret `P`, and deploys the Worker. The local copy is stored in `.wrangler/production-password`; keep that file private, back it up securely, or rotate the secret if it is lost or exposed. A production deployment without `P` cannot authenticate the administrator.

The Worker name is `rp-lite`. The default Lite database is normally `rp-lite` bound as `D1`; `VER=full` additionally requires the Full database bound as `DB`. Cloudflare account and plan limits still apply to request bodies, Worker CPU/memory, subrequests, response time, and streaming.

## Configuration

`wrangler.toml` defines these variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `Proxy` | `false` | Accepts `true` or `false` (case-insensitive). `false` sends video/audio URLs directly to the visitor. `true` routes playback and downloads through Worker endpoints. Subtitle forwarding is not controlled by this value. |
| `T` | `Lite` | Browser document title. |
| `LT` | `Lite` | Visitor-facing text in the site header and settings brand. |
| `I` | `/favicon.png` | Favicon path or URL. |
| `Moon` | `sky` | `sky` enables the dark theme and `gone` enables the light theme. Both themes use `#FA8072` for path text. |
| `P` | Unset in production | Admin password. `master-users` is injected only by local launchers; production uses a generated Secret. |
| `VER` | `lite` | `lite` uses the writable catalog in `D1`; `full` reads the existing Full catalog from `DB`. |
| `D1` | Required binding | Default writable Lite catalog store. There is no KV fallback. |
| `DB` | Required for `VER=full` | Read-only Full-compatible catalog store. It is never initialized or written by this edition. |

Example:

```toml
[vars]
Proxy = "false"
T = "My Media"
LT = "Media Library"
I = "/favicon.png"
Moon = "sky"
```

## Add a mount

1. Open `/setting` and sign in.
2. Enter a file name and an optional subfolder.
3. Enter a public HTTP(S) media URL.
4. Optionally enter up to three ordered subtitle/LRC URLs (primary, secondary, tertiary). Audio displays all three tracks; video uses only the primary track. For video, enable **H5 / Movi** only when Movi playback is required.
5. Submit the item and open its generated visitor path.

| Field | Example |
| --- | --- |
| Name | `episode-01.mkv` |
| Subfolder | `Series/Season 1` |
| Media URL | `https://media.example.com/episode-01.mkv` |
| Subtitle / LRC URLs | Up to three ordered URLs; audio displays all three, video uses the primary |
| H5 / Movi | Enabled only when Movi playback is required |

The resulting visitor URL is `/Series/Season%201/episode-01.mkv`. Reusing the same folder and file name updates that catalog row. Paths under reserved roots such as `api`, `_astro`, `admin`, `setting`, and `_astro` internals are rejected.

## Playback and public APIs

When `Proxy=false`, the item resolves to its upstream media URL. When `Proxy=true`, RP-Lite selects an internal streaming endpoint:

| Route | Use |
| --- | --- |
| `/api/v2/video/...` | Proxied native/MP4-style video path. |
| `/api/v5/video/...` | Proxied Movi video path, used for non-MP4 media and H5/Movi-forced video. |
| `/api/v2/voice/...` | Proxied audio path. |
| `/api/public/download/...` | Proxied download path when proxying is enabled. |
| `/api/public/sub?path=...&track=0\|1\|2` | Forwards the selected ordered subtitle/LRC track regardless of `Proxy`. |
| `/api/public/list` | Directory and branch search data. |
| `/api/public/item` | One public item descriptor. |
| `/api/public/locale` | UI translations. |
| `/api/public/geo` | Country-to-language fallback lookup. |
| `/api/public/font/*` | Subtitle font assets. |

The public item response includes `sizeUrl`, which remains the original media URL even when playback is proxied. This lets the visitor request size information directly from the source; the Worker only tells the browser where to request it.

Subtitle requests are fetched upstream by the Worker with URL and redirect validation. `track=0`, `track=1`, and `track=2` map to primary, secondary, and tertiary URLs. Audio requests all three for synchronized LRC display; video requests only `track=0`. The proxy setting applies only to video and audio playback/downloads, not to subtitle forwarding.

## Visitor behavior

- **Sizes:** the browser probes up to four sources concurrently, caches results, and displays `—` if CORS, HEAD, or range probing does not expose a usable size.
- **Playback progress:** saved in browser cookies per video path for this browser/domain. Audio is excluded entirely. A video with saved progress is styled as a played row.
- **Disclaimer:** only the default home page renders the disclaimer and copyright notice. Folder, media, and settings pages do not duplicate it.
- **Language:** a saved preference wins; otherwise the browser language is used; otherwise `/api/public/geo` performs a country-to-language fallback. The supported languages are English, Simplified Chinese, Japanese, and Traditional Chinese.
- **Theme:** `Moon=sky` is dark and `Moon=gone` is light; both use `#FA8072` path text. The audio card has no extra black stage and hides duplicate title, type, size, and path metadata below the player.

## Limits and security

- RP-Lite does not impose an application-level limit on JSON request bodies, media URL length, or subtitle URL length. Cloudflare's platform limits still apply.
- HTML and description mounts are not supported. Legacy HTML/description fields are not used by this edition.
- The catalog form caps a file name at 180 characters and a folder path at 1,000 characters. Search text is capped at 100 characters; branch search returns at most 300 entries.
- Upstream subtitle bodies have a 10 MiB safety cap. Media streams do not have an RP-Lite byte cap.
- No Cloudflare rate-limiting rules are preconfigured for `/api/public/sub` or other public routes. Add edge rules in Cloudflare if abuse protection is needed.
- Admin authentication uses an HMAC-SHA256 signed, HTTP-only cookie with a 2-hour lifetime (`Max-Age=7200`), `SameSite=Lax`, and `Secure` on HTTPS. Mutating requests validate same-origin `Origin` when present.
- Public media URLs must use HTTP(S). Credentials, localhost/private-network hosts, metadata hosts, and unsafe redirect targets are rejected.
- URL checks are hostname/IP based and do not resolve every DNS name before an outbound request. Add egress controls if DNS-rebinding protection is required.
- Proxy mode is intended for personal deployment workflows, not as a CDN, DRM system, or access-control layer. Upstream CORS, authentication, range support, availability, and bandwidth policies still apply.
- Do not deploy with `P=master-users`. Use the generated production Secret.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run local` | Build, inject `master-users`, and start the local Worker on `RP_HTTP_PORT` (default `12067`). |
| `npm run dev` | Build and run the development Worker workflow. |
| `npm run build` | Run Astro/TypeScript checks and build for Cloudflare. |
| `npm test` | Run the Miniflare smoke suite for auth, isolated `D1`/`DB` storage, proxying, subtitles, sizes, and i18n. |
| `npm run preview` | Start the built Worker with `P=master-users`. |
| `npm run cf:deploy` | Build, generate/reuse the production password, write Secret `P`, and deploy. |

Run `npm run build` and `npm test` after changes.

## Project structure

```text
src/
  components/Browser.astro       Browser, players, size probes, progress UI
  layouts/SiteShell.astro        Shared shell, branding, theme, home disclaimer
  lib/catalog.ts                 Lite `D1` and Full-compatible `DB` catalog projection
  lib/cloudflare.ts              Worker variables and bindings
  lib/upstream.ts                Public URL validation and safe fetches
  lib/locales.ts                 Language detection and UI strings
  pages/index.astro              Visitor home
  pages/[...path].astro          Virtual folders and media pages
  pages/setting.astro            Admin catalog management
  pages/api/                     Admin, public, and proxy endpoints
scripts/local.mjs                Local launcher
scripts/deploy.mjs               Production password and deploy helper
scripts/smoke-test.mjs           Integration tests
public/                          Favicon and subtitle font assets
wrangler.toml                    Worker, variables, and D1 bindings (`D1`, `DB`)
```

## Tests

The smoke suite verifies the binding boundary: Full fixtures are created only in `DB`, Full requests never touch the default `D1` database, and existing Full-table objects and records remain read-only. It also covers authentication, cookie lifetime, proxy modes, v2/v5 routing, three ordered subtitle/LRC tracks, audio metadata behavior, visitor-size URLs, language selection, and home-only disclaimer rendering.

The compatibility boundary is explicit: the default Lite catalog is writable through `D1`, while the existing Full database is read-only through `DB` and can never be written by RP-Lite-Compat.

## License

[MIT License](LICENSE). Copyright (c) 2026 lircia.
