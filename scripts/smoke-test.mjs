import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { languageForCountry, languageForTag } from "../src/lib/locales.ts";

const root = fileURLToPath(new URL("../dist/server/", import.meta.url));
const module = (modulePath) => ({ type: "ESModule", path: modulePath, contents: readFileSync(modulePath, "utf8") });
const modules = [
  module(path.join(root, "entry.mjs")),
  ...readdirSync(root, { recursive: true })
    .filter((name) => name.endsWith(".mjs") && name !== "entry.mjs")
    .map((name) => module(path.join(root, name)))
];
const localPassword = "master-users";
const base = "http://rp.test";
const secureBase = "https://rp.test";
const upstream = "https://media.example.test";
const subtitleUrl = `${upstream}/subtitle.vtt`;
const subtitleUrl2 = `${subtitleUrl}?track=2`;
const subtitleUrl3 = `${subtitleUrl}?track=3`;
const loginPath = "/api/admin/login";
const linksPath = "/api/admin/links";
const deletePath = "/api/admin/links/delete";
const itemPath = "/api/public/item";
const listPath = "/api/public/list";

function signedToken(issuedAt, expiresAt = issuedAt + 7200) {
  const payload = `v2.${issuedAt}.${expiresAt}`;
  const signature = createHmac("sha256", localPassword).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function upstreamResponse(request) {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const range = request.headers.get("range");
  const headers = new Headers({ "access-control-allow-origin": "*" });

  if (url.hostname === "api.country.is") {
    return new Response(JSON.stringify({ country: "JP" }), {
      headers: { "content-type": "application/json" }
    });
  }
  if (url.hostname !== "media.example.test") return new Response("Unexpected upstream", { status: 502 });

  if (url.pathname === "/subtitle.vtt") {
    const track = url.searchParams.get("track") || "1";
    return new Response(`WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nTrack ${track}\n`, {
      headers: { "content-type": "text/vtt" }
    });
  }
  if (url.pathname === "/redirect-private.ass") {
    return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/internal.ass" } });
  }
  if (url.pathname === "/too-large-sub.vtt") {
    return new Response(null, {
      headers: { "content-type": "text/vtt", "content-length": String(10 * 1024 * 1024 + 1) }
    });
  }
  if (url.pathname === "/media/redirect-private.mp4") {
    return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/internal.mp4" } });
  }
  if (url.pathname === "/media/head-size.mp4") {
    return new Response(method === "HEAD" ? null : "bytes", {
      headers: { "content-type": "video/mp4", "content-length": "1234" }
    });
  }
  if (url.pathname === "/media/range-size.mkv") {
    if (method === "HEAD") return new Response(null, { headers: { "content-type": "video/x-matroska" } });
    return new Response("x", {
      status: 206,
      headers: {
        "content-type": "video/x-matroska",
        "content-range": "bytes 0-0/4321",
        "content-length": "1"
      }
    });
  }

  headers.set("content-type", url.pathname.endsWith(".flac") ? "audio/flac" : url.pathname.endsWith(".mp4") ? "video/mp4" : "video/x-matroska");
  headers.set("content-length", "5");
  headers.set("set-cookie", "upstream_cookie=must-not-leak; Path=/");
  if (range) {
    headers.set("content-range", "bytes 0-4/5");
    return new Response(method === "HEAD" ? null : "bytes", { status: 206, headers });
  }
  return new Response(method === "HEAD" ? null : "bytes", { status: 200, headers });
}

async function smoke(bindings, run) {
  const upstreamCalls = [];
  const instance = new Miniflare(convertV4MiniflareOptions({
    modules,
    modulesRoot: root,
    compatibilityDate: "2026-11-10",
    d1Databases: ["D1", "DB"],
    bindings,
    outboundService: async (request) => {
      upstreamCalls.push({
        url: request.url,
        method: request.method,
        range: request.headers.get("range"),
        depth: request.headers.get("x-rp-media-depth")
      });
      return upstreamResponse(request);
    }
  }));

  let cookie = "";
  const request = async (target, options = {}) => {
    const {
      method,
      json,
      body: rawBody,
      headers: extraHeaders = {},
      cookie: cookieOverride,
      redirect,
      cf
    } = options;
    const headers = new Headers(extraHeaders);
    if (json !== undefined) headers.set("content-type", "application/json");
    if (!headers.has("cookie") && cookieOverride !== null) {
      const activeCookie = cookieOverride === undefined ? cookie : cookieOverride;
      if (activeCookie) headers.set("cookie", activeCookie);
    }
    const url = /^https?:\/\//.test(target) ? target : base + target;
    return instance.dispatchFetch(url, {
      method: method || (json === undefined && rawBody === undefined ? "GET" : "POST"),
      body: json === undefined ? rawBody : JSON.stringify(json),
      headers,
      redirect,
      cf
    });
  };
  const login = async (target = base) => {
    const response = await request(target + loginPath, { method: "POST", json: { password: localPassword } });
    assert.equal(response.status, 200);
    const setCookie = response.headers.get("set-cookie");
    assert.ok(setCookie);
    cookie = setCookie.split(";")[0];
    return setCookie;
  };

  try {
    await run({ request, login, db: await instance.getD1Database("D1"), fullDb: await instance.getD1Database("DB"), upstreamCalls });
  } finally {
    await instance.dispose();
  }
}

async function expectStatus(responsePromise, expected) {
  const response = await responsePromise;
  if (response.status !== expected) {
    throw new Error(`Expected ${expected}, got ${response.status}: ${(await response.text()).slice(0, 500)}`);
  }
  return response;
}

async function expectJson(responsePromise, expected = 200) {
  const response = await expectStatus(responsePromise, expected);
  return response.json();
}

assert.equal(languageForTag("zh-TW"), "zh-TW");
assert.equal(languageForTag("zh-Hant-HK"), "zh-TW");
assert.equal(languageForTag("zh-CN"), "zh");
assert.equal(languageForTag("ja-JP"), "ja");
assert.equal(languageForTag("fr-FR"), undefined);
assert.equal(languageForCountry("CN"), "zh");
assert.equal(languageForCountry("HK"), "zh-TW");
assert.equal(languageForCountry("JP"), "ja");
assert.equal(languageForCountry("US"), "en");

await smoke({ Proxy: false }, async ({ request }) => {
  const response = await expectStatus(request(loginPath, {
    method: "POST",
    json: { password: localPassword }
  }), 503);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

await smoke({ Proxy: false, P: localPassword, T: "RP Test", LT: "Library", I: "/custom.ico" }, async ({ request, login, db, upstreamCalls }) => {
  await db.prepare(
    "CREATE TABLE rp_pseudo_links (id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, " +
    "url TEXT NOT NULL, kind TEXT NOT NULL, description TEXT, poster TEXT, sub TEXT, embedded_player TEXT, " +
    "lrc TEXT, lrc2 TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)"
  ).run();
  await db.prepare(
    "INSERT INTO rp_pseudo_links (id,name,path,url,kind,created_at,updated_at) VALUES (?,?,?,?,?,?,?)"
  ).bind("legacy", "legacy.mp4", "/root/legacy.mp4", `${upstream}/media/legacy.mp4`, "video", "2026-01-01", "2026-01-01").run();
  const legacyColumnsBefore = (await db.prepare("PRAGMA table_info(rp_pseudo_links)").all()).results;
  const legacyRowsBefore = (await db.prepare("SELECT * FROM rp_pseudo_links ORDER BY id").all()).results;

  const homeResponse = await expectStatus(request("/"), 200);
  const home = await homeResponse.text();
  assert.equal(homeResponse.headers.get("x-content-type-options"), "nosniff");
  assert.equal(homeResponse.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.match(homeResponse.headers.get("permissions-policy"), /camera=\(\)/);
  assert.match(home, /<title>RP Test<\/title>/);
  assert.match(home, /href="\/custom.ico"/);
  assert.match(home, />Library<\/a>/);
  assert.match(home, /Disclaimer and copyright notices/);
  assert.match(home, /data-moon="sky"/);
  assert.match(home, /--rp-path:\s*(?:#FA8072|salmon)/i);
  assert.match(home, /--rp-bg:\s*#3e3e3e/i);
  assert.match(home, /--rp-audio-accent:\s*#D4A5B5/i);

  const setting = await expectStatus(request("/setting"), 200);
  const settingHtml = await setting.text();
  assert.equal(setting.headers.get("cache-control"), "no-store");
  assert.match(settingHtml, /id="loginForm"/);
  assert.doesNotMatch(settingHtml, /Disclaimer and copyright notices/);

  const secureHome = await expectStatus(request(secureBase + "/"), 200);
  assert.equal(secureHome.headers.get("strict-transport-security"), "max-age=31536000");

  await expectStatus(request(loginPath, {
    method: "POST",
    json: { password: localPassword },
    headers: { origin: "https://evil.example" }
  }), 403);
  const wrong = await expectStatus(request(loginPath, {
    method: "POST",
    json: { password: "wrong-password" }
  }), 401);
  assert.equal(wrong.headers.get("cache-control"), "no-store");
  assert.equal(wrong.headers.get("set-cookie"), null);

  const httpSetCookie = await login();
  assert.match(httpSetCookie, /^rp_admin=v2\.\d+\.\d+\.[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=7200$/);
  const token = httpSetCookie.split(";")[0].slice("rp_admin=".length);
  const [, issued, expires] = token.split(".");
  assert.equal(Number(expires) - Number(issued), 7200);

  const secureLogin = await expectStatus(request(`${secureBase}${loginPath}`, {
    method: "POST",
    json: { password: localPassword }
  }), 200);
  assert.match(secureLogin.headers.get("set-cookie"), /Max-Age=7200; Secure$/);
  assert.equal(secureLogin.headers.get("cache-control"), "no-store");

  const adminPage = await expectStatus(request("/setting"), 200);
  const adminHtml = await adminPage.text();
  assert.match(adminHtml, /id="itemForm"/);
  assert.match(adminHtml, /id="h5Field"/);
  assert.match(adminHtml, /name="sub2"/);
  assert.match(adminHtml, /name="sub3"/);
  assert.doesNotMatch(adminHtml, /Disclaimer and copyright notices/);

  await expectStatus(request(linksPath, { cookie: `rp_admin=${token.slice(0, -1)}x` }), 401);
  await expectStatus(request(linksPath, { cookie: "rp_admin=malformed" }), 401);
  const now = Math.floor(Date.now() / 1000);
  await expectStatus(request(linksPath, { cookie: `rp_admin=${signedToken(now - 7201)}` }), 401);
  await expectStatus(request(linksPath, { cookie: `rp_admin=${signedToken(now + 3600)}` }), 401);
  await expectStatus(request(linksPath, { cookie: `rp_admin=${signedToken(now, now + 7199)}` }), 401);

  await expectStatus(request(linksPath, {
    method: "POST",
    json: { name: "cross-origin.mp4", url: `${upstream}/media/cross-origin.mp4` },
    headers: { origin: "https://evil.example" }
  }), 403);
  await expectStatus(request(deletePath, {
    method: "POST",
    json: { id: "anything" },
    headers: { origin: "https://evil.example" }
  }), 403);

  const add = async (item) => (await expectJson(request(linksPath, {
    method: "POST",
    json: { folder: "/", kind: "video", ...item }
  }), 200)).item;
  const upstreamCallsBeforeAdds = upstreamCalls.length;

  const mp4 = await add({
    name: "x.MP4",
    folder: "Series/Season 1",
    url: `${upstream}/media/x.mp4`,
    sub: subtitleUrl,
    sub2: subtitleUrl2,
    sub3: subtitleUrl3
  });
  const mkv = await add({
    name: "file.mkv",
    folder: "Series/Season 1",
    url: `${upstream}/media/file.mkv`,
    sub: subtitleUrl,
    h5: true
  });
  const audio = await add({
    name: "file.flac",
    folder: "Series",
    url: `${upstream}/media/file.flac`,
    sub: subtitleUrl,
    h5: true
  });
  const headSize = await add({
    name: "head-size.mp4",
    folder: "Sizes",
    url: `${upstream}/media/head-size.mp4`
  });
  const rangeSize = await add({
    name: "range-size.mkv",
    folder: "Sizes",
    url: `${upstream}/media/range-size.mkv`
  });
  const longUrl = `${upstream}/media/long.mp4?token=${"a".repeat(16 * 1024)}`;
  const longUrlItem = await add({ name: "long-url.mp4", folder: "Long", url: longUrl });
  const redirectSub = await add({
    name: "redirect-sub.mp4",
    folder: "Security",
    url: `${upstream}/media/redirect-sub.mp4`,
    sub: `${upstream}/redirect-private.ass`
  });
  const oversizedSub = await add({
    name: "oversized-sub.mp4",
    folder: "Security",
    url: `${upstream}/media/oversized-sub.mp4`,
    sub: `${upstream}/too-large-sub.vtt`
  });

  assert.equal(mp4.path, "/root/Series/Season 1/x.MP4");
  assert.equal("size" in mp4, false);
  assert.equal(mkv.h5, true);
  assert.equal(audio.kind, "audio");
  assert.equal(audio.h5, false);
  assert.equal("size" in headSize, false);
  assert.equal("size" in rangeSize, false);
  assert.equal(upstreamCalls.length, upstreamCallsBeforeAdds, "mounting must not probe upstream media");

  await expectStatus(request(linksPath, {
    method: "POST",
    json: { name: "test.html", kind: "html", url: `${upstream}/media/test.html` }
  }), 400);
  await expectStatus(request(itemPath, {
    method: "POST",
    json: { path: "/root/test.html" }
  }), 404);

  const item = async (target) => (await expectJson(request(itemPath, {
    method: "POST",
    json: { path: target }
  }), 200)).item;

  const publicMp4 = await item(mp4.path);
  assert.equal(publicMp4.url, `${upstream}/media/x.mp4`);
  assert.equal(publicMp4.download, `${upstream}/media/x.mp4`);
  assert.equal(publicMp4.sizeUrl, `${upstream}/media/x.mp4`);
  assert.equal(publicMp4.size, undefined);
  assert.equal(publicMp4.sub, true);
  assert.equal(publicMp4.subtitleCount, 3);
  assert.equal(publicMp4.movi, false);
  const publicMkv = await item(mkv.path);
  assert.equal(publicMkv.movi, true);
  assert.equal(publicMkv.h5, true);
  const publicAudio = await item(audio.path);
  assert.equal(publicAudio.sizeUrl, `${upstream}/media/file.flac`);
  assert.equal(publicAudio.size, undefined);
  assert.equal(publicAudio.h5, false);
  assert.equal(publicAudio.sub, true);
  assert.equal(publicAudio.subtitleCount, 1);
  assert.equal((await item(longUrlItem.path)).url, longUrl);
  assert.equal((await item(longUrlItem.path)).sizeUrl, longUrl);

  const sizes = await expectJson(request(listPath, {
    method: "POST",
    json: { path: "/root/Sizes" }
  }), 200);
  assert.deepEqual(sizes.items.map(({ name, sizeUrl }) => [name, sizeUrl]), [
    ["head-size.mp4", `${upstream}/media/head-size.mp4`],
    ["range-size.mkv", `${upstream}/media/range-size.mkv`]
  ]);
  assert.ok(sizes.items.every((entry) => !("size" in entry)));

  const child = await expectStatus(request("/Series"), 200);
  assert.doesNotMatch(await child.text(), /Disclaimer and copyright notices/);
  const mediaPage = await expectStatus(request("/Series/Season%201/x.MP4"), 200);
  assert.doesNotMatch(await mediaPage.text(), /Disclaimer and copyright notices/);

  await expectStatus(request("/api/v2/video/Series/Season%201/x.MP4", { headers: { range: "bytes=0-4" } }), 403);
  await expectStatus(request("/api/v5/video/Series/Season%201/file.mkv", { headers: { range: "bytes=0-4" } }), 403);
  await expectStatus(request("/api/v2/voice/Series/file.flac", { headers: { range: "bytes=0-4" } }), 403);
  await expectStatus(request("/api/public/download/Series/Season%201/x.MP4", { headers: { range: "bytes=0-4" } }), 403);

  for (const [track, marker] of [[0, "Track 1"], [1, "Track 2"], [2, "Track 3"]]) {
    const subtitle = await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(mp4.path)}&track=${track}`), 200);
    assert.ok((await subtitle.text()).includes(marker));
    assert.equal(subtitle.headers.get("content-type"), "text/plain; charset=utf-8");
  }
  await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(mp4.path)}&track=3`), 404);
  const audioSubtitle = await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(audio.path)}&track=0`), 200);
  assert.ok((await audioSubtitle.text()).includes("Track 1"));
  await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(audio.path)}&track=1`), 404);
  await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(redirectSub.path)}`), 502);
  await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(oversizedSub.path)}`), 502);

  await expectStatus(request(linksPath, {
    method: "POST",
    json: { name: "private.mp4", url: "http://127.0.0.1/private.mp4" }
  }), 400);
  await expectStatus(request(linksPath, {
    method: "POST",
    json: { name: "private-sub.mp4", url: `${upstream}/media/private-sub.mp4`, sub: "http://localhost/sub.vtt" }
  }), 400);
  await expectStatus(request(linksPath, {
    method: "POST",
    json: { name: "credentials.mp4", url: "https://user:pass@media.example.test/media/credentials.mp4" }
  }), 400);

  const columns = (await db.prepare("PRAGMA table_info(rp_lite_catalog)").all()).results.map(({ name }) => name);
  assert.ok(!columns.includes("size"));
  assert.ok(!columns.includes("description"));
  assert.ok(columns.includes("folder"));
  assert.ok(columns.includes("name"));
  assert.ok(columns.includes("subtitle_url"));
  assert.ok(columns.includes("subtitle_urls"));
  assert.ok(columns.includes("force_movi"));
  const storedSubtitles = await db.prepare("SELECT subtitle_urls FROM rp_lite_catalog WHERE name = ? LIMIT 1").bind("x.MP4").first("subtitle_urls");
  assert.deepEqual(JSON.parse(storedSubtitles), [subtitleUrl, subtitleUrl2, subtitleUrl3]);
  const indexes = (await db.prepare("PRAGMA index_list(rp_lite_catalog)").all()).results.map(({ name }) => name);
  assert.ok(indexes.includes("rp_lite_catalog_folder_idx"));

  const beforeDelete = await db.prepare("SELECT count(*) AS n FROM rp_lite_catalog").first("n");
  await expectStatus(request(deletePath, { method: "POST", json: { id: "' OR 1=1 --" } }), 404);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM rp_lite_catalog").first("n"), beforeDelete);
  await expectStatus(request(deletePath, { method: "POST", json: { id: audio.id } }), 200);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM rp_lite_catalog WHERE id = ?").bind(audio.id).first("n"), 0);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM rp_lite_catalog WHERE id = ?").bind(mp4.id).first("n"), 1);
  await expectStatus(request("/Series/file.flac"), 403);

  assert.deepEqual(
    (await db.prepare("PRAGMA table_info(rp_pseudo_links)").all()).results,
    legacyColumnsBefore,
    "legacy table schema must remain unchanged"
  );
  assert.deepEqual(
    (await db.prepare("SELECT * FROM rp_pseudo_links ORDER BY id").all()).results,
    legacyRowsBefore,
    "legacy table data must remain unchanged"
  );

  const locale = await expectJson(request("/api/public/locale?lang=zh"), 200);
  assert.match(locale.translations.complaints, /网站管理者或许将在收到通知后核实，并在适当情况下移除相关条目或停止提供访问。/);
  assert.match(locale.translations.responsibility, /本站使用公共仓库提供的模板独立搭建。/);
  await expectStatus(request("/api/public/locale?lang=fr"), 400);
  const geo = await expectJson(request("/api/public/geo"), 200);
  assert.equal(geo.country, "JP");
  assert.equal(geo.lang, "ja");

  const logout = await expectStatus(request("/api/admin/logout", { method: "POST" }), 200);
  assert.match(logout.headers.get("set-cookie"), /^rp_admin=; Path=\/; HttpOnly; SameSite=Lax; Max-Age=0$/);
});

await smoke({ Proxy: true, Moon: "gone", P: localPassword, T: "RP Proxy", LT: "Proxy Library", I: "/favicon.png" }, async ({ request, login, db, upstreamCalls }) => {
  const home = await expectStatus(request("/"), 200);
  const homeHtml = await home.text();
  assert.match(homeHtml, /data-moon="gone"/);
  assert.match(homeHtml, /--rp-path:\s*#4F6A70/i);

  await login();
  const add = async (item) => (await expectJson(request(linksPath, {
    method: "POST",
    json: { folder: "/", kind: "video", ...item }
  }), 200)).item;
  const upstreamCallsBeforeAdds = upstreamCalls.length;

  const normal = await add({ name: "normal.mp4", url: `${upstream}/media/normal.mp4`, sub: subtitleUrl });
  const forced = await add({ name: "forced.mp4", url: `${upstream}/media/forced.mp4`, h5: true });
  const movi = await add({ name: "movi.mkv", url: `${upstream}/media/movi.mkv` });
  const audio = await add({ name: "audio.flac", url: `${upstream}/media/audio.flac`, h5: true, sub: subtitleUrl });
  await add({ name: "redirect-private.mp4", url: `${upstream}/media/redirect-private.mp4` });

  const item = async (target) => (await expectJson(request(itemPath, {
    method: "POST",
    json: { path: target }
  }), 200)).item;
  const publicNormal = await item(normal.path);
  const publicForced = await item(forced.path);
  const publicMovi = await item(movi.path);
  const publicAudio = await item(audio.path);
  assert.equal(publicNormal.url, "/api/v2/video/normal.mp4");
  assert.equal(publicNormal.download, "/api/public/download/normal.mp4");
  assert.equal(publicNormal.sizeUrl, `${upstream}/media/normal.mp4`);
  assert.equal(publicNormal.size, undefined);
  assert.equal(publicForced.url, "/api/v5/video/forced.mp4");
  assert.equal(publicForced.movi, true);
  assert.equal(publicMovi.url, "/api/v5/video/movi.mkv");
  assert.equal(publicAudio.url, "/api/v2/voice/audio.flac");
  assert.equal(publicAudio.sizeUrl, `${upstream}/media/audio.flac`);
  assert.equal(publicAudio.size, undefined);
  assert.equal(publicAudio.h5, false);
  assert.equal(publicAudio.movi, false);
  assert.equal(upstreamCalls.length, upstreamCallsBeforeAdds, "mount and item resolution must not fetch media metadata");

  const normalPlayback = await expectStatus(request(publicNormal.url, { headers: { range: "bytes=0-4" } }), 206);
  assert.equal(await normalPlayback.text(), "bytes");
  assert.equal(normalPlayback.headers.get("content-type"), "video/mp4");
  assert.equal(normalPlayback.headers.get("x-content-type-options"), "nosniff");
  assert.equal(normalPlayback.headers.get("content-security-policy"), "default-src 'none'; sandbox");
  assert.equal(normalPlayback.headers.get("set-cookie"), null);
  await expectStatus(request(publicForced.url, { headers: { range: "bytes=0-4" } }), 206);
  await expectStatus(request(publicMovi.url, { headers: { range: "bytes=0-4" } }), 206);
  await expectStatus(request(publicAudio.url, { headers: { range: "bytes=0-4" } }), 206);

  await expectStatus(request("/api/v2/video/forced.mp4"), 404);
  await expectStatus(request("/api/v5/video/normal.mp4"), 404);
  await expectStatus(request("/api/v2/video/normal.mp4", { headers: { "x-rp-media-depth": "5" } }), 508);
  await expectStatus(request("/api/v2/video/redirect-private.mp4"), 502);

  const download = await expectStatus(request(publicNormal.download, { headers: { range: "bytes=0-4" } }), 206);
  assert.match(download.headers.get("content-disposition"), /^attachment;/);
  await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(normal.path)}`), 200);

  const normalUpstream = upstreamCalls.find((call) => call.url === `${upstream}/media/normal.mp4` && call.method === "GET");
  assert.ok(normalUpstream);
  assert.equal(normalUpstream.range, "bytes=0-4");
  assert.equal(normalUpstream.depth, "1");

  const columns = (await db.prepare("PRAGMA table_info(rp_lite_catalog)").all()).results.map(({ name }) => name);
  assert.ok(!columns.includes("size"));
  assert.ok(!columns.includes("description"));
  assert.ok(columns.includes("folder"));
  assert.ok(columns.includes("subtitle_url"));
  assert.ok(columns.includes("subtitle_urls"));
  assert.ok(columns.includes("force_movi"));
});

const fullSchema = "CREATE TABLE rp_pseudo_links (" +
  "id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, url TEXT NOT NULL, kind TEXT NOT NULL, " +
  "description TEXT, poster TEXT, sub TEXT, embedded_multi INTEGER NOT NULL DEFAULT 0, embedded_player TEXT, " +
  "lrc TEXT, lrc2 TEXT, size INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)";
const fullSchemaWithoutSize = "CREATE TABLE rp_pseudo_links (" +
  "id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, url TEXT NOT NULL, kind TEXT NOT NULL, " +
  "description TEXT, poster TEXT, sub TEXT, embedded_multi INTEGER NOT NULL DEFAULT 0, embedded_player TEXT, " +
  "lrc TEXT, lrc2 TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)";
const encodePath = (value) => value.split("/").map(encodeURIComponent).join("/");

await smoke({ VER: "full", Proxy: true, P: localPassword }, async ({ request, login, db, fullDb }) => {
  const tables = async (database) => (await database.prepare(
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name LIKE 'rp_%' ORDER BY name"
  ).all()).results;
  const liteTables = () => tables(db);
  const fullTables = () => tables(fullDb);
  assert.deepEqual(await liteTables(), []);
  assert.deepEqual(await fullTables(), []);
  await expectStatus(request(linksPath), 401);
  await login();
  await expectStatus(request(linksPath, { method: "POST", json: { name: "write.mp4", url: `${upstream}/media/write.mp4` } }), 403);
  await expectStatus(request(deletePath, { method: "POST", json: { id: "first" } }), 403);
  assert.deepEqual(await liteTables(), [], "full reads must not create Lite tables");
  assert.equal((await expectJson(request(linksPath), 200)).items.length, 0);
  assert.equal((await expectJson(request(listPath, { method: "POST", json: { path: "/root" } }), 200)).items.length, 0);
  assert.deepEqual(await fullTables(), [], "full catalog reads must remain schema-free before the legacy table exists");
  assert.deepEqual(await liteTables(), [], "full catalog reads must not touch the default D1 binding");

  const settingHtml = await (await expectStatus(request("/setting"), 200)).text();
  assert.match(settingHtml, /Full database · Read only/);
  assert.match(settingHtml, /data-readonly=\{String\(readOnly\)\}|data-readonly="true"/);
  assert.doesNotMatch(settingHtml, /id="itemForm"/);

  await fullDb.prepare(fullSchema).run();
  const fixtures = [
    ["first", "[Nekomoe kissaten] 01.mkv", "video", "/root/学生会也有洞", subtitleUrl, null, null],
    ["second", "[Sakurato] 01.MP4", "video", "/root/学生会也有洞", null, null, null],
    ["audio", "[Ani] soundtrack.mp3", "audio", "/root/学生会也有洞", null, subtitleUrl, subtitleUrl2],
    ["image", "[LoliHouse] image.jpg", "image", "/root/学生会也有洞", null, null, null],
    ["file", "readme.txt", "file", "/root/学生会也有洞", null, null, null],
    ["html", "index.html", "html", "/root/学生会也有洞", null, null, null],
    ["single", "[Anti-DEI] single.mkv", "video", "/root/Single", null, null, null]
  ];
  await fullDb.batch(fixtures.map(([id, name, kind, folder, sub, lrc, lrc2], index) => fullDb.prepare(
    "INSERT INTO rp_pseudo_links (id,name,path,url,kind,sub,lrc,lrc2,size,created_at,updated_at) " +
    "VALUES (?,?,?,?,?,?,?,?,?,?,?)"
  ).bind(
    id,
    name,
    folder + "/" + name,
    `${upstream}/media/${id}.mp4`,
    kind,
    sub,
    lrc,
    lrc2,
    1000 + index,
    "2026-01-01T00:00:00.000Z",
    "2026-01-01T00:00:00.000Z"
  )));
  const schemaBefore = (await fullDb.prepare("PRAGMA table_info(rp_pseudo_links)").all()).results;
  const rowsBefore = (await fullDb.prepare("SELECT * FROM rp_pseudo_links ORDER BY id").all()).results;
  assert.deepEqual(await fullTables(), [{ name: "rp_pseudo_links" }]);

  const catalog = await expectJson(request(linksPath), 200);
  assert.equal(catalog.items.length, 4);
  assert.deepEqual(catalog.items.map(({ name }) => name).sort(), [
    "[Ani] soundtrack.mp3",
    "[Nekomoe kissaten] 01.mkv",
    "[Sakurato] 01.MP4",
    "[Anti-DEI] single.mkv"
  ].sort());

  const rootList = await expectJson(request(listPath, { method: "POST", json: { path: "/root" } }), 200);
  assert.deepEqual(rootList.items.map(({ name }) => name).sort(), ["Single", "学生会也有洞"].sort());
  const groupedList = await expectJson(request(listPath, {
    method: "POST",
    json: { path: "/root/学生会也有洞" }
  }), 200);
  assert.deepEqual(groupedList.items.map(({ name }) => name).sort(), [
    "[Ani] soundtrack.mp3",
    "[Nekomoe kissaten]",
    "[Sakurato]"
  ].sort());

  const mapped = "/root/学生会也有洞/[Nekomoe kissaten]/[Nekomoe kissaten] 01.mkv";
  const mappedItem = (await expectJson(request(itemPath, { method: "POST", json: { path: mapped } }), 200)).item;
  assert.equal(mappedItem.path, mapped);
  assert.match(mappedItem.url, /^\/api\/v5\/video\//);
  assert.equal(mappedItem.subtitleCount, 1);
  await expectStatus(request(mappedItem.url, { headers: { range: "bytes=0-4" } }), 206);
  const subtitle = await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(mapped)}`), 200);
  assert.match(await subtitle.text(), /Track 1/);
  await expectStatus(request(encodePath(mapped.slice(5))), 200);
  await expectStatus(request(encodePath("/Single/[Anti-DEI] single.mkv")), 200);
  await expectStatus(request(encodePath("/学生会也有洞/[LoliHouse] image.jpg")), 403);
  await expectStatus(request(encodePath("/学生会也有洞/[Nekomoe kissaten] 01.mkv")), 403);

  const audioItem = (await expectJson(request(itemPath, {
    method: "POST",
    json: { path: "/root/学生会也有洞/[Ani] soundtrack.mp3" }
  }), 200)).item;
  assert.equal(audioItem.sub, true, "full-mode audio must expose its LRC tracks");
  assert.equal(audioItem.subtitleCount, 2);
  const lyricA = await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(audioItem.path)}&track=0`), 200);
  assert.match(await lyricA.text(), /Track 1/);
  const lyricB = await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(audioItem.path)}&track=1`), 200);
  assert.match(await lyricB.text(), /Track 2/);
  await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(audioItem.path)}&track=2`), 404);
  await expectStatus(request(audioItem.url, { headers: { range: "bytes=0-4" } }), 206);

  await expectStatus(request(linksPath, { method: "POST", json: { name: "write.mp4", url: `${upstream}/media/write.mp4` } }), 403);
  await expectStatus(request(deletePath, { method: "POST", json: { id: "first" } }), 403);
  assert.deepEqual(await liteTables(), [], "full mode must not create or alter Lite tables through D1");
  assert.deepEqual(await fullTables(), [{ name: "rp_pseudo_links" }], "full mode must only use the Full DB binding");
  assert.deepEqual((await fullDb.prepare("PRAGMA table_info(rp_pseudo_links)").all()).results, schemaBefore);
  assert.deepEqual((await fullDb.prepare("SELECT * FROM rp_pseudo_links ORDER BY id").all()).results, rowsBefore);
});

await smoke({ VER: "full", Proxy: true, P: localPassword }, async ({ request, login, db, fullDb }) => {
  const liteTables = async () => (await db.prepare(
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name LIKE 'rp_%' ORDER BY name"
  ).all()).results;
  const fullTables = async () => (await fullDb.prepare(
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name LIKE 'rp_%' ORDER BY name"
  ).all()).results;
  assert.deepEqual(await liteTables(), []);
  await fullDb.prepare(fullSchemaWithoutSize).run();
  await fullDb.batch([
    ["first", "[Nekomoe kissaten] old.mkv", "video", subtitleUrl, null, null],
    ["second", "[Sakurato] old.MP4", "video", null, null, null],
    ["audio", "[Ani] old.mp3", "audio", null, subtitleUrl, subtitleUrl2]
  ].map(([id, name, kind, sub, lrc, lrc2]) => fullDb.prepare(
    "INSERT INTO rp_pseudo_links (id,name,path,url,kind,sub,lrc,lrc2,created_at,updated_at) " +
    "VALUES (?,?,?,?,?,?,?,?,?,?)"
  ).bind(
    id,
    name,
    `/root/旧版/${name}`,
    `${upstream}/media/${id}.mp4`,
    kind,
    sub,
    lrc,
    lrc2,
    "2026-01-01T00:00:00.000Z",
    "2026-01-01T00:00:00.000Z"
  )));
  const schemaBefore = (await fullDb.prepare("PRAGMA table_info(rp_pseudo_links)").all()).results;
  const rowsBefore = (await fullDb.prepare("SELECT * FROM rp_pseudo_links ORDER BY id").all()).results;
  assert.ok(!schemaBefore.some(({ name }) => name === "size"));
  await login();
  const catalog = await expectJson(request(linksPath), 200);
  assert.equal(catalog.items.length, 3);
  const mapped = "/root/旧版/[Nekomoe kissaten]/[Nekomoe kissaten] old.mkv";
  const item = (await expectJson(request(itemPath, { method: "POST", json: { path: mapped } }), 200)).item;
  await expectStatus(request(item.url, { headers: { range: "bytes=0-4" } }), 206);
  await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(mapped)}`), 200);
  const oldAudio = (await expectJson(request(itemPath, {
    method: "POST",
    json: { path: "/root/旧版/[Ani] old.mp3" }
  }), 200)).item;
  assert.equal(oldAudio.subtitleCount, 2);
  await expectStatus(request(`/api/public/sub?path=${encodeURIComponent(oldAudio.path)}&track=1`), 200);
  await expectStatus(request(linksPath, { method: "POST", json: { name: "write.mp4", url: `${upstream}/media/write.mp4` } }), 403);
  assert.deepEqual((await fullDb.prepare("PRAGMA table_info(rp_pseudo_links)").all()).results, schemaBefore);
  assert.deepEqual((await fullDb.prepare("SELECT * FROM rp_pseudo_links ORDER BY id").all()).results, rowsBefore);
  assert.deepEqual(
    await fullTables(),
    [{ name: "rp_pseudo_links" }],
    "full mode without size must not create or alter Full catalog tables"
  );
  assert.deepEqual(await liteTables(), [], "full mode without size must not touch the default D1 binding");
});
console.log("RP Lite smoke tests passed: auth, lite/full catalogs, proxy, subtitles, and i18n.");
