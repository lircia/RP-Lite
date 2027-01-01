# RP-Lite-Compat

[English](README.md) · [简体中文](README.zh-CN.md) · 日本語

RP-Lite-Compat は、HTTP(S) の動画・音声を分かりやすいフォルダー形式の URL で公開する軽量なセルフホスト型メディアブラウザーの Full データベース互換版です。既定の Lite カタログは Cloudflare D1 の `D1` バインディングに保存し、`VER=full` の場合は既存の Full カタログを読み取り専用の `DB` バインディングから取得します。メディア本体は元の配信元に残ります。

> [!IMPORTANT]
> RP-Lite は、マウントされたメディアをホスト、選択、審査、またはライセンス供与しません。所有している、または配布を許可されているコンテンツにのみ使用してください。各デプロイの運営者が、そのデプロイ、カタログ、および利用について責任を負います。組み込みの免責事項はホームページにのみ表示されます。

## プロジェクト設計

RP-Lite-Compat は Lite と Full のデータアクセスを明確に分離しています。

- **Lite カタログは `D1`。** 書き込み可能な Lite カタログは既定の `D1` バインディングを通じて `rp_lite_catalog` に保存されます。Workers KV のバインディング、読み書き、フォールバック、移行処理はありません。
- **Full 互換は読み取り専用の `DB`。** `VER=full` では、独立した `DB` バインディングを通じて既存の `rp_pseudo_links` を読み取ります。この版は Full カタログのテーブルを作成、変更、移行、書き込みせず、`D1` 経由で Full カタログへアクセスすることもありません。
- **動画と音声のみ。** HTML、画像、テキストなどのマウント形式は対象外で、カタログにも表示されません。
- **メディアは配信元から直接提供。** マウントが保存するのは URL とルーティング情報です。メディアを D1 や R2 へ複製しません。
- **サイズは訪問者が取得。** Worker は元のメディアアドレスを `sizeUrl` として返し、訪問者のブラウザーが `HEAD`、必要なら 1 バイトの `Range` リクエストでサイズを取得します。RP-Lite はサイズを保存せず、マウント作成時にもメディアメタデータを取得しません。

最初の Lite カタログアクセス時に、次のテーブルが `D1` に自動作成されます。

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

## 機能

- フォルダーナビゲーション、ブランチ全体の検索、デスクトップ/モバイル対応、直接ダウンロード、多言語 UI。
- MP4 はブラウザー標準の HTML5 プレーヤーを使用します。その他の動画形式は既定で Movi を使用します。**H5 / Movi** を有効にすると、MP4 を含む動画を Movi で再生します。
- 音声は専用の円形レコードカードを使用します。埋め込みカバーを優先し、ない場合はテーマ対応の固定フォールバックを表示します。左に円形カバー、右にタイトル、その下に最大 3 トラックの同期 LRC を配置し、主・次・第 3 の順で文字サイズを小さくして同時表示します。音声カードにはメディアパスを表示せず、余分な黒いステージも作成しません。
- 動画の再生位置はパスごとにブラウザーの Cookie へ保存され、再訪問時に復元されます。音声は進捗 Cookie を一切読み書きしないため、進捗処理のエラーで再生できなくなることはありません。
- 再生位置が保存された動画は、薄いグレー背景と黒/濃色の文字で再生済みとして表示されます。
- 各項目には最大 3 つの順序付き字幕/LRC URL（主・次・第 3）を保存でき、`/api/public/sub` の `track=0|1|2` で転送します。音声は 3 トラックすべてを同期 LRC/タイムライン歌詞として表示し、動画は現在、主トラック（`track=0`）だけを字幕オーバーレイに使用します。ASS/SSA は JASSUB、その他の字幕は WebVTT フォールバックで表示します。
- `Proxy` でメディアプロキシを制御します。既定値は `false` です。有効にすると動画、音声、ダウンロードが Worker のストリーミング経由になります。字幕転送はこの設定の影響を受けません。
- `T` はページタイトル、`LT` は訪問者向けページ文言、`I` はファビコンを設定します。
- ダークテーマ（`Moon=sky`）とライトテーマ（`Moon=gone`）を内蔵し、両方のパス文字色に `#FA8072` を使用します。
- 英語、簡体字中国語、日本語、繁体字中国語を自動選択します。

## 技術構成

| レイヤー | 実装 |
| --- | --- |
| アプリケーション | Astro 7、サーバー出力 |
| 実行環境 | Cloudflare Workers / ローカル Wrangler |
| メタデータ | Cloudflare D1：`D1` は書き込み可能な Lite、`DB` は読み取り専用の Full 互換カタログ |
| プレーヤー | 標準 HTML5 動画/音声、Movi、JASSUB |
| 検証 | TypeScript、Astro Check、Miniflare スモークテスト |

## 必要環境

### デプロイ環境

- Cloudflare アカウントと Wrangler のログイン。
- Lite カタログ用として、通常 `rp-lite` という名前の D1 データベースを `D1` バインディングで Worker に接続します。
- `VER=full` の場合は、既存の Full 互換 D1 データベースを `DB` としてバインドします。テンプレートでは `re-play` を使用していますが、実際の `database_name` と `database_id` を確認してください。
- 本番管理画面用の Cloudflare Secret `P`。

### ローカル環境

- Node.js **24 LTS**
- npm
- ソースのクローンやバージョン管理を行う場合のみ Git
- ローカル DB サーバーのインストールは不要。ローカル D1 データは `.wrangler/state` に保存されます。

Wrangler/workerd はネイティブバイナリを使用します。対応する Windows、macOS、一般的な x86_64/arm64 Linux では動作しやすい一方、Termux では Android のバージョン、CPU アーキテクチャ、互換 workerd の有無により起動できない場合があります。すべての端末での動作は保証されません。

## ローカル実行

ローカルプレビューの固定パスワードは `master-users` です。開発専用であり、本番パスワードとして使用しないでください。

### Windows

プロジェクトディレクトリで PowerShell を開きます。

```powershell
.\Run-Local.cmd
```

`Run-Local.cmd` は Node.js、npm、Astro、Wrangler を確認し、必要な依存関係がない場合は `npm ci --omit=dev` で本番依存関係のみを導入し、固定バージョンのローカル Wrangler ランタイムだけを追加します。開発・テスト専用の依存関係は導入せず、その後 <http://127.0.0.1:12423> で RP-Lite を起動します。

開発プレビュー用の `Local.cmd` も残しています。依存関係を確認し、既定ポート `12067` と同じローカルパスワードで起動します。

```powershell
.\Local.cmd
```

### Linux

ディストリビューションの推奨方法で Node.js 24 LTS と npm を導入し、次を実行します。

```sh
cd /path/to/RP-Lite
npm ci --include=dev
RP_HTTP_PORT=12423 npm run local
```

<http://127.0.0.1:12423> を開き、`Ctrl+C` で停止します。

### Termux

```sh
pkg update
pkg install nodejs-lts git
cd /path/to/RP-Lite
npm ci --include=dev
RP_HTTP_PORT=12423 npm run local
```

workerd を起動できない場合は、Termux パッケージを更新し、CPU アーキテクチャが対応しているか確認してください。ネイティブランタイム非対応の端末では、別のローカル Node/Workers 環境が必要です。

### ローカルデータとポート

- `Local.cmd`: 開発プレビュー、既定 `127.0.0.1:12067`。
- `Run-Local.cmd`: 依存関係を自動確認するランチャー、`127.0.0.1:12423`。
- `npm run local`: ビルド、`P=master-users` の注入、Wrangler 起動を行います。
- ローカル D1 状態: `.wrangler/state`。既定の Lite カタログは `D1`、Full 互換カタログは独立した `DB` バインディングを使用します。
- ローカルストレージが空の場合、最初のカタログ利用時に `rp_lite_catalog` が作成されます。

## Cloudflare へのデプロイ

1. Wrangler で Cloudflare にログインします。
2. 既定の Lite カタログ用に、`rp-lite` という名前の D1 データベースを作成または選択します。
3. `wrangler.toml` で `D1` としてバインドされていることを確認します。
4. `VER=full` の場合は既存の Full 互換データベースを `DB` としてバインドし、`database_name` と `database_id` を確認します。
5. `[vars]`、特に `VER`、`Proxy`、`T`、`LT`、`I`、`Moon` を確認します。
6. 次を実行します。

```sh
npm ci --include=dev
npm run cf:deploy
```

`npm run cf:deploy` はビルド後、英字と数字を含む 8 文字の本番パスワードを生成または再利用し、Cloudflare Secret `P` に書き込んで Worker をデプロイします。ローカル控えは `.wrangler/production-password` に保存されます。安全に保管し、漏えい時や紛失時には Secret をローテーションしてください。本番環境で `P` がない場合、管理画面にはログインできません。

Worker 名は `rp-lite` です。既定の Lite データベースは通常 `rp-lite` を `D1` としてバインドし、`VER=full` ではさらに Full データベースを `DB` としてバインドする必要があります。Cloudflare アカウントとプランのリクエストサイズ、CPU/メモリ、サブリクエスト、応答時間、ストリーミング制限は引き続き適用されます。

## 設定変数

`wrangler.toml` は次の変数を定義します。

| 変数 | 既定値 | 用途 |
| --- | --- | --- |
| `Proxy` | `false` | 大小文字を区別せず `true` または `false` のみ受け付けます。`false` では動画/音声の URL を訪問者へ直接返し、`true` では再生とダウンロードを Worker 経由にします。字幕転送はこの値の対象外です。 |
| `T` | `Lite` | ブラウザーのページタイトル。 |
| `LT` | `Lite` | 訪問者ページ上部と設定画面のブランド文言。 |
| `I` | `/favicon.png` | ファビコンのパスまたは URL。 |
| `Moon` | `sky` | `sky` はダークテーマ、`gone` はライトテーマです。両方のパス文字色は `#FA8072` です。 |
| `P` | 本番では未設定 | 管理パスワード。ローカル起動時のみ `master-users` を注入し、本番では生成した Secret を使用します。 |
| `VER` | `lite` | `lite` は `D1` の書き込み可能なカタログ、`full` は `DB` の既存 Full カタログを使用します。 |
| `D1` | 必須バインディング | 既定の書き込み可能な Lite カタログ保存先です。KV フォールバックはありません。 |
| `DB` | `VER=full` で必須 | 読み取り専用の Full 互換カタログです。この版が初期化または書き込みを行うことはありません。 |

例:

```toml
[vars]
Proxy = "false"
T = "My Media"
LT = "Media Library"
I = "/favicon.png"
Moon = "sky"
```

## マウントの追加

1. `/setting` を開いてログインします。
2. ファイル名と任意のサブフォルダーを入力します。
3. 公開 HTTP(S) メディア URL を入力します。
4. 最大 3 つの順序付き字幕/LRC URL（主・次・第 3）を任意で設定します。音声は 3 トラックすべてを表示し、動画は主トラックのみを使用します。動画では必要に応じて **H5 / Movi** を有効にします。
5. 送信し、生成された訪問者 URL を開きます。

| 項目 | 例 |
| --- | --- |
| ファイル名 | `episode-01.mkv` |
| サブフォルダー | `Series/Season 1` |
| メディア URL | `https://media.example.com/episode-01.mkv` |
| 字幕 / LRC URL | 主・次・第 3 の順で最大 3 つ。音声は全 3 トラック、動画は主トラックを使用 |
| H5 / Movi | Movi 再生を強制する場合のみ有効化 |

訪問者 URL は `/Series/Season%201/episode-01.mkv` のようになります。同じフォルダーとファイル名で再送信すると、そのカタログ行を更新します。`api`、`_astro`、`admin`、`setting` などの予約ルートはマウントに使用できません。

## 再生と公開 API

`Proxy=false` では配信元の URL を直接使用します。`Proxy=true` では RP-Lite が内部ストリーミング端点を選択します。

| ルート | 用途 |
| --- | --- |
| `/api/v2/video/...` | 標準/MP4 形式向けの動画プロキシ。 |
| `/api/v5/video/...` | 非 MP4 および H5/Movi 指定動画向けの Movi プロキシ。 |
| `/api/v2/voice/...` | 音声プロキシ。 |
| `/api/public/download/...` | プロキシ有効時のダウンロード経路。 |
| `/api/public/sub?path=...&track=0\|1\|2` | `Proxy` に関係なく選択した順序付き字幕/LRC トラックを転送。 |
| `/api/public/list` | ディレクトリとブランチ検索のデータ。 |
| `/api/public/item` | 公開アイテム情報。 |
| `/api/public/locale` | UI 翻訳。 |
| `/api/public/geo` | 国から言語を推定するフォールバック。 |
| `/api/public/font/*` | 字幕フォント資産。 |

公開アイテムの `sizeUrl` は、再生がプロキシされていても常に元のメディア URL です。Worker はサイズの取得先だけを訪問者へ伝え、実際のリクエストは訪問者のブラウザーが行います。

字幕は Worker が URL とリダイレクトを検証して上流から取得します。`track=0`、`track=1`、`track=2` はそれぞれ主・次・第 3 字幕に対応します。音声は同期 LRC 表示のために 3 トラックすべてを要求し、動画は `track=0` のみを要求します。`Proxy` は動画・音声の再生とダウンロードだけを制御し、字幕転送には影響しません。

## 訪問者側の動作

- **サイズ:** 最大 4 件を同時取得し、同じ URL の結果をキャッシュします。CORS、HEAD、Range の制限でサイズを取得できない場合は `—` を表示します。
- **再生位置:** 動画のみ、パスごとに現在のブラウザー/ドメインの Cookie へ保存します。音声は対象外です。再生位置がある動画は再生済みスタイルになります。
- **免責事項:** 既定のホームページだけに免責事項と権利通知を表示します。フォルダー、メディア、設定ページには重複表示しません。
- **言語:** 保存済み設定、ブラウザー言語、`/api/public/geo` による国ベースのフォールバックの順で選択します。英語、簡体字中国語、日本語、繁体字中国語に対応します。
- **テーマ:** `Moon=sky` はダークテーマ、`Moon=gone` はライトテーマで、両方のパス文字色は `#FA8072` です。音声カードは余分な黒いステージを作らず、プレーヤー下にタイトル、種類、サイズ、パスを重複表示しません。

## 制限とセキュリティ

- RP-Lite は JSON リクエストボディ、メディア URL、字幕 URL の長さにアプリケーション独自の制限を設けません。Cloudflare のプラットフォーム制限は適用されます。
- HTML と説明文のマウントは未対応です。旧データの HTML/説明フィールドはこの版では使用しません。
- 管理フォームではファイル名を 180 文字、フォルダーパスを 1,000 文字までに制限します。検索語は 100 文字、ブランチ検索結果は最大 300 件です。
- 上流字幕レスポンスには 10 MiB の安全上限があります。メディアストリームには RP-Lite 独自のバイト上限はありません。
- `/api/public/sub` その他の公開ルートには Cloudflare レート制限を事前設定していません。不正利用対策が必要な場合は Cloudflare のエッジルールを追加してください。
- 管理認証は HMAC-SHA256 署名付き HTTP-only Cookie を使用し、有効期間は 2 時間（`Max-Age=7200`）、`SameSite=Lax`、HTTPS では `Secure` です。変更リクエストは `Origin` がある場合に同一オリジンを検証します。
- 公開メディア URL は HTTP(S) のみ許可し、認証情報、localhost/プライベートネットワーク、メタデータホスト、安全でないリダイレクト先を拒否します。
- URL 検証はホスト名/IP ベースで、送信前にすべての DNS 名を解決するものではありません。DNS rebinding 対策が必要な場合は下り通信制御を追加してください。
- プロキシモードは個人向けのデプロイ機能であり、CDN、DRM、アクセス制御システムではありません。上流の CORS、認証、Range、可用性、帯域ポリシーは引き続き適用されます。
- 本番環境で `P=master-users` を使用しないでください。生成された本番 Secret を使用してください。

## コマンド

| コマンド | 用途 |
| --- | --- |
| `npm run local` | ビルド、`master-users` の注入、`RP_HTTP_PORT`（既定 `12067`）でローカル Worker 起動。 |
| `npm run dev` | ビルドして開発用 Worker フローを実行。 |
| `npm run build` | Astro/TypeScript チェックと Cloudflare ビルド。 |
| `npm test` | 認証、`D1`/`DB` 分離、プロキシ、字幕、サイズ、i18n のスモークテスト。 |
| `npm run preview` | `P=master-users` でビルド済み Worker を起動。 |
| `npm run cf:deploy` | ビルド、本番パスワードの生成/再利用、Secret `P` の書き込み、デプロイ。 |

変更後は `npm run build` と `npm test` を実行してください。

## プロジェクト構成

```text
src/
  components/Browser.astro       ブラウザー、プレーヤー、サイズ取得、再生位置 UI
  layouts/SiteShell.astro        共通シェル、ブランド、テーマ、ホーム免責事項
  lib/catalog.ts                 Lite `D1` と Full 互換 `DB` のカタログ変換
  lib/cloudflare.ts              Worker 変数とバインディング
  lib/upstream.ts                公開 URL 検証と安全な取得
  lib/locales.ts                 言語判定と UI 文言
  pages/index.astro              訪問者ホーム
  pages/[...path].astro          仮想フォルダーとメディアページ
  pages/setting.astro            管理画面
  pages/api/                     管理、公開、プロキシ API
scripts/local.mjs                ローカル起動スクリプト
scripts/deploy.mjs               本番パスワードとデプロイ補助
scripts/smoke-test.mjs           統合スモークテスト
public/                          ファビコンと字幕フォント資産
wrangler.toml                    Worker、変数、D1 二重バインディング（`D1`、`DB`）
```

## テスト

スモークテストはバインディング境界を検証します。Full のテストデータは `DB` にのみ作成され、Full リクエストが既定の `D1` に触れることはなく、旧 Full テーブルとレコードは読み取り専用のままです。さらに認証、2 時間 Cookie、プロキシモード、v2/v5 ルーティング、字幕、3 トラック字幕/LRC ルーティング、訪問者向けサイズ URL、言語選択、ホーム限定の免責事項を検証します。

版の境界は明確です。既定の Lite カタログは `D1` で書き込み可能、既存の Full データベースは `DB` で読み取り専用であり、RP-Lite-Compat が Full データベースへ書き込むことはありません。

## ライセンス

[MIT License](LICENSE)。Copyright (c) 2026 lircia。
