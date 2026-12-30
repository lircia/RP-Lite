import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../dist/server/", import.meta.url));
const module = (modulePath) => ({ type: "ESModule", path: modulePath, contents: readFileSync(modulePath, "utf8") });
const modules = [
  module(path.join(root, "entry.mjs")),
  ...readdirSync(root, { recursive: true }).filter((name) => name.endsWith(".mjs") && name !== "entry.mjs").map((name) => module(path.join(root, name)))
];
const base = "http://rp.test";
const external = "https://media.example.test/sample";
const subtitle = "https://media.example.test/sub.vtt";
const mounts = "/api/admin/links";
const apiItem = "/api/public/item";
const apiList = "/api/public/list";

async function smoke(bindings, run) {
  const instance = new Miniflare(convertV4MiniflareOptions({
    modules, modulesRoot: root,
    compatibilityDate: "2026-11-10", d1Databases: ["D1"], bindings,
    outboundService: (request) => {
      if (request.url === subtitle) return new Response("WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nTest\n");
      if (request.url === external) return new Response("bytes", {
        status: request.headers.has("range") ? 206 : 200,
        headers: { "content-type": "application/octet-stream", "content-range": "bytes 0-4/5" }
      });
      return new Response("Unexpected upstream", { status: 502 });
    }
  }));
  let cookie;
  const request = (path, body, extra = {}) => {
    const { redirect, ...headers } = extra;
    return instance.dispatchFetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect,
      headers: { ...(cookie ? { cookie } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }
    });
  };
  const login = async () => {
    const response = await request("/api/admin/login", { password: "master-users" });
    assert.equal(response.status, 200);
    cookie = response.headers.get("set-cookie").split(";")[0];
  };
  try { await run({ request, login, db: await instance.getD1Database("D1") }); }
  finally { await instance.dispose(); }
}
const status = async (promise, expected) => {
  const response = await promise;
  if (response.status !== expected) throw new Error("Expected " + expected + ", got " + response.status + ": " + (await response.text()).slice(0, 300));
  return response;
};
const rows = async (db) => (await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'rp_%'").all()).results;

await smoke({ Proxy: "false", T: "RP Test", LT: "Library", I: "/custom.ico" }, async ({ request, login, db }) => {
  const home = await (await status(request("/"), 200)).text();
  assert.match(home, /<title>RP Test<\/title>/);
  assert.match(home, /href="\/custom.ico"/);
  assert.match(home, />Library<\/a>/);
  assert.match(home, /Disclaimer and copyright notices/);
  assert.doesNotMatch(home, /href="\/(?:table|setting)"/);
  for (const path of ["/table", "/admin", "/Local/Pash", "/setup", "/api/public/track", "/missing"]) {
    await status(request(path), 403);
  }
  assert.deepEqual(await rows(db), [{ name: "rp_pseudo_links" }]);
  await status(request(mounts, { name: "anonymous.mp4", url: external }), 401);
  await login();
  const setting = await (await status(request("/setting"), 200)).text();
  assert.match(setting, /id="mountDrawer"/);
  assert.doesNotMatch(setting, /Disclaimer and copyright notices/);
  const add = async (name, extra) => (await (await status(request(mounts, { name, url: external, ...extra }), 200)).json()).item;
  const mp4 = await add("x.MP4", { sub: subtitle });
  const mkv = await add("file.mkv", { folder: "/Series/Season 1", sub: subtitle });
  const audio = await add("file.flac", { folder: "/Series", sub: subtitle });
  const html = await add("test.html", { kind: "html", description: "<p>test</p>" });
  const inferredMp4 = await add("extensionless", { url: external + ".mp4" });
  assert.equal(mp4.path, "/root/x.MP4");
  assert.equal(mkv.path, "/root/Series/Season 1/file.mkv");
  assert.equal(audio.kind, "audio");
  assert.equal(audio.sub, undefined);
  assert.equal(html.kind, "html");
  const item = async (path) => (await (await status(request(apiItem, { path }), 200)).json()).item;
  const publicMp4 = await item(mp4.path);
  assert.equal(publicMp4.url, external);
  assert.equal(publicMp4.download, external);
  assert.equal(publicMp4.size, 5);
  assert.equal((await item(inferredMp4.path)).url, external + ".mp4");
  assert.equal((await item(mkv.path)).url, external);
  assert.equal((await item(audio.path)).url, external);
  assert.equal((await item(html.path)).description, "<p>test</p>");
  const childPage = await (await status(request("/Series"), 200)).text();
  assert.doesNotMatch(childPage, /Disclaimer and copyright notices/);
  const mediaPage = await (await status(request("/x.MP4"), 200)).text();
  assert.doesNotMatch(mediaPage, /Disclaimer and copyright notices/);
  assert.equal(await db.prepare("SELECT size FROM rp_pseudo_links WHERE path = ?").bind(mp4.path).first("size"), 5);
  const result = await (await request(apiList, { path: "/root/Series", q: "file" })).json();
  assert.equal(result.items.length, 2);
  assert.ok(result.items.every(({ size }) => size === 5));
  assert.ok(result.items.every(({ download }) => download === external));
  const subDir = await (await status(request("/Series/Season%201/"), 200)).text();
  assert.doesNotMatch(subDir, /Disclaimer and copyright notices/);
  await status(request("/api/v2/video/x.MP4", undefined, { range: "bytes=0-4" }), 403);
  await status(request("/api/v5/video/Series/Season%201/file.mkv", undefined, { range: "bytes=0-4" }), 403);
  await status(request("/api/v2/voice/Series/file.flac", undefined, { range: "bytes=0-4" }), 403);
  await status(request("/api/public/download/x.MP4", undefined, { range: "bytes=0-4" }), 403);
  const forwardedSubtitle = await status(request("/api/public/sub?path=" + encodeURIComponent(mp4.path)), 200);
  assert.equal(forwardedSubtitle.headers.get("location"), null);
  assert.match(await forwardedSubtitle.text(), /^WEBVTT/);
  await status(request("/api/public/sub?path=" + encodeURIComponent(audio.path)), 404);
  await status(request(mounts + "/delete", { id: audio.id }), 200);
  await status(request("/Series/file.flac"), 403);
  assert.deepEqual(await rows(db), [{ name: "rp_pseudo_links" }]);
});
await smoke({ Proxy: "true", T: "RP Test", LT: "Library", I: "/custom.ico" }, async ({ request, login }) => {
  await login();
  const add = async (name, extra) => (await (await status(request(mounts, { name, url: external, ...extra }), 200)).json()).item;
  const mp4 = await add("x.MP4", { sub: subtitle });
  const mkv = await add("file.mkv", { folder: "/Series/Season 1", sub: subtitle });
  const audio = await add("file.flac", { folder: "/Series", sub: subtitle });
  const item = async (path) => (await (await status(request(apiItem, { path }), 200)).json()).item;
  assert.equal((await item(mp4.path)).url, "/api/v2/video/x.MP4");
  assert.equal((await item(mp4.path)).download, "/api/public/download/x.MP4");
  assert.equal((await item(mkv.path)).url, "/api/v5/video/Series/Season%201/file.mkv");
  assert.equal((await item(audio.path)).url, "/api/v2/voice/Series/file.flac");
  await status(request("/api/v2/video/x.MP4", undefined, { range: "bytes=0-4" }), 206);
  await status(request("/api/v5/video/Series/Season%201/file.mkv", undefined, { range: "bytes=0-4" }), 206);
  await status(request("/api/v2/voice/Series/file.flac", undefined, { range: "bytes=0-4" }), 206);
  await status(request("/api/public/download/x.MP4", undefined, { range: "bytes=0-4" }), 206);
  await status(request("/api/public/sub?path=" + encodeURIComponent(mp4.path)), 200);
});
await smoke({ VER: "full", Proxy: "true" }, async ({ request, login, db }) => {
  await status(request("/"), 200);
  await login();
  await status(request(mounts, { name: "write.mp4", url: external }), 403);
  await status(request(mounts + "/delete", { id: "first" }), 403);
  assert.deepEqual(await rows(db), []);
  await db.prepare("CREATE TABLE rp_pseudo_links (id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, url TEXT NOT NULL, kind TEXT NOT NULL, description TEXT, poster TEXT, sub TEXT, embedded_multi INTEGER NOT NULL DEFAULT 0, embedded_player TEXT, lrc TEXT, lrc2 TEXT, size INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)").run();
  await db.prepare("CREATE TABLE rp_settings (key TEXT PRIMARY KEY, value TEXT, updated_at INTEGER)").run();
  const fixtures = [
    ["first", "[Nekomoe kissaten] 01.mkv", "video", "/root/学生会也有洞", subtitle],
    ["second", "[Sakurato] 01.MP4", "video", "/root/学生会也有洞", null],
    ["audio", "[Ani] soundtrack.mp3", "audio", "/root/学生会也有洞", subtitle],
    ["image", "[LoliHouse] image.jpg", "image", "/root/学生会也有洞", null],
    ["file", "readme.txt", "file", "/root/学生会也有洞", null],
    ["html", "index.html", "html", "/root/学生会也有洞", null],
    ["single", "[Anti-DEI] single.mkv", "video", "/root/Single", null]
  ];
  await db.batch(fixtures.map(([id, name, kind, folder, sub]) => db.prepare(
    "INSERT INTO rp_pseudo_links (id,name,path,url,kind,sub,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)"
  ).bind(id, name, folder + "/" + name, external, kind, sub, "2026-01-01", "2026-01-01")));
  const before = (await db.prepare("SELECT id, path FROM rp_pseudo_links ORDER BY id").all()).results;
  const setting = await (await status(request("/setting"), 200)).text();
  assert.match(setting, /Full database · Read only/);
  assert.doesNotMatch(setting, /id="itemForm"/);
  const list = await (await status(request(apiList, { path: "/root/学生会也有洞" }), 200)).json();
  assert.deepEqual(list.items.map(({ name }) => name).sort(), ["[Ani] soundtrack.mp3", "[Nekomoe kissaten]", "[Sakurato]"]);
  const catalog = await (await request(mounts)).json();
  assert.equal(catalog.items.length, 4);
  const mapped = "/root/学生会也有洞/[Nekomoe kissaten]/[Nekomoe kissaten] 01.mkv";
  const item = await (await status(request(apiItem, { path: mapped }), 200)).json();
  await status(request(item.item.url, undefined, { range: "bytes=0-4" }), 206);
  await status(request("/api/public/sub?path=" + encodeURIComponent(mapped)), 200);
  const encode = (value) => value.split("/").map(encodeURIComponent).join("/");
  await status(request(encode(mapped.slice(5))), 200);
  await status(request(encode("/学生会也有洞/[Nekomoe kissaten] 01.mkv")), 403);
  await status(request(encode("/学生会也有洞/[LoliHouse] image.jpg")), 403);
  await status(request(encode("/Single/[Anti-DEI] single.mkv")), 200);
  await status(request(mounts, { name: "write.mp4", url: external }), 403);
  await status(request(mounts + "/delete", { id: "first" }), 403);
  assert.deepEqual((await db.prepare("SELECT id, path FROM rp_pseudo_links ORDER BY id").all()).results, before);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM rp_settings").first("n"), 0);
});
console.log("RP Lite smoke tests passed in lite and full modes.");
