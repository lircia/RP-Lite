import type { AppEnv } from "./cloudflare";
import { fullVideoTag, groupFullVideos, virtualGroups } from "./full-database";
import { isMovi, normalizeRootPath, parentPath, reservedMountPath, type PseudoKind } from "./mount-path";
import { publicHttpUrl } from "./upstream";

export type VideoPathVersion = "v2" | "v5";

export interface CatalogItem {
  id: string;
  folder: string;
  name: string;
  path: string;
  url: string;
  kind: PseudoKind;
  subtitles: string[];
  forceMovi: boolean;
  createdAt: string;
  updatedAt: string;
}

type CatalogRow = {
  id: string;
  folder: string;
  name: string;
  url: string;
  kind: PseudoKind;
  subtitle_url?: string | null;
  subtitle_urls?: string | null;
  force_movi?: number | null;
  created_at: string;
  updated_at: string;
};

type FullCatalogRow = {
  id: string;
  name: string;
  path: string;
  url: string;
  kind: PseudoKind;
  sub?: string | null;
  lrc?: string | null;
  lrc2?: string | null;
  created_at: string;
  updated_at: string;
};

const schemaCache = new WeakMap<D1Database, Promise<void>>();
const selectedColumns = "id, folder, name, url, kind, subtitle_url, subtitle_urls, force_movi, created_at, updated_at";

function requireDatabase(env: AppEnv) {
  if (!env.D1) throw new Error("D1 binding is required; Workers KV is not supported.");
  return env.D1;
}

function requireFullDatabase(env: AppEnv) {
  if (!env.DB) throw new Error("DB binding is required when VER is full.");
  return env.DB;
}

async function initializeCatalog(db: D1Database) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS rp_lite_catalog (" +
    "id TEXT PRIMARY KEY, folder TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, url TEXT NOT NULL, " +
    "kind TEXT NOT NULL CHECK (kind IN ('video', 'audio')), subtitle_url TEXT, " +
    "subtitle_urls TEXT NOT NULL DEFAULT '[]', " +
    "force_movi INTEGER NOT NULL DEFAULT 0 CHECK (force_movi IN (0, 1)), " +
    "created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (folder, name))"
  ).run();
  const columns = await db.prepare("PRAGMA table_info(rp_lite_catalog)").all<{ name?: string }>();
  if (!(columns.results ?? []).some(({ name }) => name === "subtitle_urls")) {
    await db.prepare("ALTER TABLE rp_lite_catalog ADD COLUMN subtitle_urls TEXT NOT NULL DEFAULT '[]'").run();
  }
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS rp_lite_catalog_folder_idx ON rp_lite_catalog(folder, name)"
  ).run();
}

function ensureCatalog(db: D1Database) {
  let pending = schemaCache.get(db);
  if (!pending) {
    pending = initializeCatalog(db).catch((error) => {
      schemaCache.delete(db);
      throw error;
    });
    schemaCache.set(db, pending);
  }
  return pending;
}

function catalogPath(folder: string, name: string) {
  return "/root/" + (folder ? folder + "/" : "") + name;
}

function mapRow(row: CatalogRow): CatalogItem {
  return {
    id: row.id,
    folder: row.folder,
    name: row.name,
    path: catalogPath(row.folder, row.name),
    url: row.url,
    kind: row.kind,
    subtitles: subtitleUrls(row.subtitle_urls, row.subtitle_url),
    forceMovi: row.kind === "video" && Number(row.force_movi) === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function subtitleUrls(serialized?: string | null, legacy?: string | null) {
  if (serialized) {
    try {
      const parsed = JSON.parse(serialized);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((value): value is string => typeof value === "string")
          .map((value) => value.trim())
          .filter(Boolean)
          .slice(0, 3);
      }
    } catch { /* Fall back to the legacy single-subtitle column. */ }
  }
  return legacy?.trim() ? [legacy.trim()] : [];
}

async function fullSelectedColumns(db: D1Database) {
  const result = await db.prepare("PRAGMA table_info(rp_pseudo_links)").all<{ name?: string }>();
  const columns = new Set((result.results ?? []).map(({ name }) => name).filter((name): name is string => Boolean(name)));
  return [
    "id", "name", "path", "url", "kind", "sub", "created_at", "updated_at",
    ...(columns.has("lrc") ? ["lrc"] : []),
    ...(columns.has("lrc2") ? ["lrc2"] : []),
    ...(columns.has("size") ? ["size"] : [])
  ].join(", ");
}

function mapFullRow(row: FullCatalogRow): CatalogItem {
  const { folder } = folderFromPath(row.path);
  const lyricUrls = [row.lrc, row.lrc2]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));
  const subtitles = row.kind === "audio"
    ? (lyricUrls.length ? lyricUrls : row.sub?.trim() ? [row.sub.trim()] : [])
    : row.sub?.trim() ? [row.sub.trim()] : [];
  return {
    id: row.id,
    folder,
    name: row.name,
    path: row.path,
    url: row.url,
    kind: row.kind,
    subtitles,
    forceMovi: false,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function readFullCatalog(env: AppEnv, folder?: string) {
  const db = requireFullDatabase(env);
  try {
    const selected = await fullSelectedColumns(db);
    const statement = folder
      ? db.prepare(
          "SELECT " + selected + " FROM rp_pseudo_links " +
          "WHERE kind IN ('video', 'audio') AND path >= ? AND path < ? ORDER BY path"
        ).bind("/root/" + folder + "/", "/root/" + folder + "/" + "\uffff")
      : db.prepare(
          "SELECT " + selected + " FROM rp_pseudo_links " +
          "WHERE kind IN ('video', 'audio') ORDER BY path"
        );
    const result = await statement.all<FullCatalogRow>();
    return (result.results ?? []).map(mapFullRow);
  } catch (error) {
    if (/no such table:\s*(?:main\.)?rp_pseudo_links/i.test(String(error))) return [];
    throw error;
  }
}

async function readFullItem(env: AppEnv, path: string) {
  const db = requireFullDatabase(env);
  try {
    const selected = await fullSelectedColumns(db);
    const row = await db.prepare(
      "SELECT " + selected + " FROM rp_pseudo_links WHERE kind IN ('video', 'audio') AND path = ? LIMIT 1"
    ).bind(path).first<FullCatalogRow>();
    return row ? mapFullRow(row) : null;
  } catch (error) {
    if (/no such table:\s*(?:main\.)?rp_pseudo_links/i.test(String(error))) return null;
    throw error;
  }
}

async function readCatalog(env: AppEnv, folder?: string) {
  const db = requireDatabase(env);
  await ensureCatalog(db);

  let statement;
  if (folder === undefined) {
    statement = db.prepare(
      "SELECT " + selectedColumns + " FROM rp_lite_catalog " +
      "WHERE kind IN ('video', 'audio') ORDER BY folder, name"
    );
  } else if (folder === "") {
    statement = db.prepare(
      "SELECT " + selectedColumns + " FROM rp_lite_catalog " +
      "WHERE kind IN ('video', 'audio') ORDER BY folder, name"
    );
  } else {
    const escaped = folder.replace(/[\\%_]/g, "\\$&");
    statement = db.prepare(
      "SELECT " + selectedColumns + " FROM rp_lite_catalog " +
      "WHERE kind IN ('video', 'audio') AND (folder = ? OR folder LIKE ? ESCAPE '\\') " +
      "ORDER BY folder, name"
    ).bind(folder, escaped + "/%");
  }

  const result = await statement.all<CatalogRow>();
  return (result.results ?? []).map(mapRow);
}

function visible(items: CatalogItem[]) {
  return items.filter(({ path, kind }) =>
    !reservedMountPath(path) && (kind === "video" || kind === "audio")
  );
}

function folderFromPath(path: string) {
  const relative = normalizeRootPath(path).slice("/root/".length);
  const slash = relative.lastIndexOf("/");
  return slash < 0
    ? { folder: "", name: relative }
    : { folder: relative.slice(0, slash), name: relative.slice(slash + 1) };
}

export async function allItems(env: AppEnv): Promise<CatalogItem[]> {
  if (env.VER === "full") {
    const items = await readFullCatalog(env);
    return visible(groupFullVideos(items));
  }
  return visible(await readCatalog(env));
}

export async function itemsUnder(env: AppEnv, path: string): Promise<CatalogItem[]> {
  const key = normalizeRootPath(path);
  if (env.VER === "full") {
    return (await allItems(env)).filter((item) => item.path === key || item.path.startsWith(key + "/"));
  }
  const { folder } = folderFromPath(key);
  if (key === "/root") return visible(await readCatalog(env, ""));
  const exact = await readCatalog(env, folder);
  return visible(exact.filter((item) => item.path === key || item.path.startsWith(key + "/")));
}

export async function getItem(env: AppEnv, path: string) {
  const key = normalizeRootPath(path);
  if (key === "/root" || reservedMountPath(key)) return null;
  if (env.VER === "full") {
    const original = await readFullItem(env, key);
    const parent = parentPath(key);
    if (original && !fullVideoTag(original)) return original;
    if (!original && !virtualGroups.has(parent.slice(parent.lastIndexOf("/") + 1))) return null;
    // Byte-range requests need the physical parent and its possible virtual children.
    const physicalDir = original ? parent : parentPath(parent);
    const folder = physicalDir.slice("/root/".length);
    return groupFullVideos(await readFullCatalog(env, folder)).find((item) => item.path === key) ?? null;
  }
  const { folder, name } = folderFromPath(key);
  if (!name) return null;
  const items = await readCatalog(env, folder);
  return items.find((item) => item.folder === folder && item.name === name) ?? null;
}

export function publicPlaybackPath(
  item: Pick<CatalogItem, "kind" | "path" | "name" | "url" | "forceMovi">,
  proxy = false
) {
  if (!proxy) return item.url;
  const prefix = item.kind === "audio"
    ? "/api/v2/voice"
    : item.forceMovi || isMovi(item.name, item.url) ? "/api/v5/video" : "/api/v2/video";
  return prefix + assetPath(item.path);
}

export function publicDownloadPath(path: string) {
  return "/api/public/download" + assetPath(path);
}

function assetPath(path: string) {
  return normalizeRootPath(path).slice(5).split("/").map(encodeURIComponent).join("/");
}

export function adminItem(value: CatalogItem) {
  return {
    id: value.id,
    name: value.name,
    path: value.path,
    kind: value.kind,
    h5: value.forceMovi,
    subtitleCount: value.subtitles.length
  };
}

export function publicItem(value: CatalogItem, proxy = false) {
  const { id: _id, subtitles, forceMovi, ...item } = value;
  return {
    ...item,
    url: publicPlaybackPath({ ...item, forceMovi }, proxy),
    sizeUrl: value.url,
    download: proxy ? publicDownloadPath(value.path) : value.url,
    h5: forceMovi,
    movi: value.kind === "video" && (forceMovi || isMovi(value.name, value.url)),
    sub: subtitles.length > 0,
    subtitleCount: subtitles.length
  };
}

export function listItems(items: CatalogItem[], path = "/root", query = "", proxy = false) {
  const current = normalizeRootPath(path);
  const search = query.trim().slice(0, 100);
  const lower = search.toLocaleLowerCase();
  const nodes = new Map<string, {
    name: string;
    path: string;
    isDir: boolean;
    kind?: PseudoKind;
    updatedAt?: string;
    sizeUrl?: string;
    download?: string;
  }>();
  const matches = (name: string) => !lower || name.toLocaleLowerCase().includes(lower);
  let exists = current === "/root";
  for (const item of items) {
    if (!item.path.startsWith(current + "/")) continue;
    exists = true;
    const parts = item.path.slice(current.length + 1).split("/");
    const name = parts.pop()!;
    let pointer = current;
    for (const folder of lower ? parts : parts.slice(0, 1)) {
      pointer += "/" + folder;
      if (matches(folder)) {
        const latest = nodes.get(pointer)?.updatedAt ?? "";
        nodes.set(pointer, {
          name: folder,
          path: pointer,
          isDir: true,
          updatedAt: latest > item.updatedAt ? latest : item.updatedAt
        });
      }
    }
    if ((!parts.length || lower) && matches(item.name || name)) {
      nodes.set(item.path, {
        name: item.name || name,
        path: item.path,
        isDir: false,
        kind: item.kind,
        updatedAt: item.updatedAt,
        sizeUrl: item.url,
        download: proxy ? publicDownloadPath(item.path) : item.url
      });
    }
  }
  const results = [...nodes.values()].sort((a, b) =>
    Number(b.isDir) - Number(a.isDir) ||
    a.name.localeCompare(b.name, "zh-CN") ||
    a.path.localeCompare(b.path)
  );
  return {
    path: current,
    query: search,
    exists,
    items: lower ? results.slice(0, 300) : results,
    truncated: Boolean(lower && results.length > 300)
  };
}

function webUrl(value: string, label: string) {
  if (!value.trim()) return undefined;
  try {
    return publicHttpUrl(value).href;
  } catch {
    throw new Error(label + " must be a public HTTP or HTTPS URL.");
  }
}

function invalidPart(part: string) {
  return !part || part === "." || part === ".." || /[\\/\u0000-\u001f\u007f]/.test(part);
}

function normalizeFolder(input: string) {
  const parts = input.trim().split("/").filter(Boolean);
  if (parts.some(invalidPart)) throw new Error("Enter a valid folder and file name.");
  return parts.join("/");
}

export async function createItem(env: AppEnv, input: {
  folder: string;
  name: string;
  url: string;
  kind: string;
  subtitles: string[];
  h5?: boolean;
}) {
  const db = requireDatabase(env);
  if (input.kind !== "video" && input.kind !== "audio") throw new Error("Invalid item type.");

  const folder = normalizeFolder(input.folder);
  const name = input.name.trim();
  if (invalidPart(name) || name.length > 180 || input.folder.length > 1000) {
    throw new Error("Enter a valid folder and file name.");
  }

  const path = catalogPath(folder, name);
  encodeURI(path);
  if (reservedMountPath(path)) throw new Error("This path is reserved by RP Lite.");

  const kind = input.kind as PseudoKind;
  const url = webUrl(input.url, "Media URL") ?? "";
  if (!url) throw new Error("Media URL is required.");
  const subtitles = input.subtitles
    .map((value, index) => webUrl(value, `Subtitle ${index + 1} URL`))
    .filter((value): value is string => Boolean(value))
    .slice(0, 3);

  await ensureCatalog(db);
  const existing = (await readCatalog(env, folder)).find((item) => item.folder === folder && item.name === name);
  const conflict = (await readCatalog(env)).find((item) =>
    item.path !== path && (item.path.startsWith(path + "/") || path.startsWith(item.path + "/"))
  );
  if (conflict) throw new Error("This path conflicts with a mounted file or folder.");

  const now = new Date().toISOString();
  const item: CatalogItem = {
    id: existing?.id ?? crypto.randomUUID(),
    folder,
    name,
    path,
    url,
    kind,
    subtitles,
    forceMovi: kind === "video" && input.h5 === true,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };

  const result = await db.prepare(
    "INSERT INTO rp_lite_catalog (id, folder, name, url, kind, subtitle_url, subtitle_urls, force_movi, created_at, updated_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(folder, name) DO UPDATE SET url = excluded.url, kind = excluded.kind, " +
    "subtitle_url = excluded.subtitle_url, subtitle_urls = excluded.subtitle_urls, " +
    "force_movi = excluded.force_movi, updated_at = excluded.updated_at"
  ).bind(
    item.id,
    item.folder,
    item.name,
    item.url,
    item.kind,
    item.subtitles[0] ?? null,
    JSON.stringify(item.subtitles),
    item.forceMovi ? 1 : 0,
    item.createdAt,
    item.updatedAt
  ).run();
  if (!result.meta.changes) throw new Error("This item could not be saved.");
  return item;
}

export async function deleteItem(env: AppEnv, id: string) {
  const db = requireDatabase(env);
  await ensureCatalog(db);
  const item = await db.prepare("SELECT id FROM rp_lite_catalog WHERE id = ? LIMIT 1")
    .bind(id)
    .first<{ id: string }>();
  if (!item) return false;
  const result = await db.prepare("DELETE FROM rp_lite_catalog WHERE id = ?").bind(id).run();
  return Boolean(result.meta.changes);
}

export { normalizeRootPath, parentPath } from "./mount-path";
