import type { AppEnv } from "./cloudflare";
import { fullVideoTag, groupFullVideos, virtualGroups } from "./full-database";
import { isMovi, normalizeRootPath, parentPath, reservedMountPath, type PseudoKind } from "./mount-path";

export type VideoPathVersion = "v2" | "v5";
export interface PseudoItem {
  id: string;
  name: string;
  path: string;
  url: string;
  kind: PseudoKind;
  description?: string;
  sub?: string;
  size?: number;
  createdAt: string;
  updatedAt: string;
}
type MountRow = Pick<PseudoItem, "id" | "name" | "path" | "url" | "kind"> & {
  description?: string | null;
  sub?: string | null;
  size?: number | null;
  created_at: string;
  updated_at: string;
};

const liteColumns = "id, name, path, url, kind, description, sub, size, created_at, updated_at";
const fullColumns = "id, name, path, url, kind, sub, size, created_at, updated_at";
const fullColumnsWithoutSize = "id, name, path, url, kind, sub, created_at, updated_at";

function requireDatabase(env: AppEnv) {
  if (!env.D1) throw new Error("D1 binding is required; KV storage is not supported.");
  return env.D1;
}

function requireWritable(env: AppEnv) {
  if (env.VER !== "lite") throw new Error("The full database is read-only.");
}

async function tableColumns(db: D1Database) {
  const result = await db.prepare("PRAGMA table_info(rp_pseudo_links)").all<{ name?: string }>();
  return new Set((result.results ?? []).map(({ name }) => name).filter((name): name is string => Boolean(name)));
}

async function ensureLiteTable(db: D1Database) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS rp_pseudo_links (" +
    "id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, url TEXT NOT NULL, " +
    "kind TEXT NOT NULL, description TEXT, sub TEXT, size INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)"
  ).run();

  // Existing Lite databases created by older versions do not have size.
  // Add it in place so the mount catalog remains usable without manual SQL.
  const columns = await tableColumns(db);
  if (!columns.has("size")) {
    try {
      await db.prepare("ALTER TABLE rp_pseudo_links ADD COLUMN size INTEGER").run();
    } catch (error) {
      if (!/duplicate column|already exists/i.test(String(error))) throw error;
    }
  }
}

function mapRow(row: MountRow): PseudoItem {
  const size = typeof row.size === "number" && Number.isFinite(row.size) && row.size >= 0 ? row.size : undefined;
  return {
    id: row.id, name: row.name, path: row.path, url: row.url, kind: row.kind,
    description: row.kind === "html" ? row.description || undefined : undefined,
    sub: row.kind === "video" ? row.sub || undefined : undefined,
    size,
    createdAt: row.created_at, updatedAt: row.updated_at
  };
}

async function readD1(env: AppEnv, path?: string, directory = false) {
  const db = requireDatabase(env);
  const full = env.VER === "full";
  if (!full) await ensureLiteTable(db);

  const columns = await tableColumns(db);
  const selectedColumns = full
    ? (columns.has("size") ? fullColumns : fullColumnsWithoutSize)
    : liteColumns;
  const condition = full ? "kind IN ('video', 'audio')" : "kind IN ('video', 'audio', 'html')";
  const where = condition + (path === undefined ? "" : directory ? " AND path >= ? AND path < ?" : " AND path = ?");

  try {
    const statement = db.prepare("SELECT " + selectedColumns +
      " FROM rp_pseudo_links WHERE " + where + " ORDER BY path");
    const result = await (path === undefined ? statement : directory
      ? statement.bind(path + "/", path + "0")
      : statement.bind(path)).all<MountRow>();
    return (result.results ?? []).map(mapRow);
  } catch (error) {
    if (/no such table:\s*(?:main\.)?rp_pseudo_links/i.test(String(error))) return [];
    throw error;
  }
}

export async function allItems(env: AppEnv): Promise<PseudoItem[]> {
  const items = await readD1(env);
  if (env.VER === "full") {
    return groupFullVideos(items.filter((item) => !reservedMountPath(item.path)));
  }
  return items.filter(({ path, kind }) => !reservedMountPath(path) && ["video", "audio", "html"].includes(kind));
}

export async function getItem(env: AppEnv, path: string) {
  const key = normalizeRootPath(path);
  if (key === "/root" || reservedMountPath(key)) return null;
  if (env.VER === "full") {
    const original = (await readD1(env, key))[0];
    const parent = parentPath(key);
    if (original && !fullVideoTag(original)) return original;
    if (!original && !virtualGroups.has(parent.slice(parent.lastIndexOf("/") + 1))) return null;
    // Byte-range requests only need the physical parent and its possible virtual children.
    const physicalDir = original ? parent : parentPath(parent);
    return groupFullVideos(await readD1(env, physicalDir, true)).find((item) => item.path === key) ?? null;
  }
  return (await readD1(env, key))[0] ?? null;
}

export function publicPlaybackPath(item: Pick<PseudoItem, "kind" | "path" | "name" | "url">, proxy = false) {
  if (item.kind === "html") return "";
  if (!proxy) return item.url;
  const prefix = item.kind === "audio" ? "/api/v2/voice" : isMovi(item.name, item.url) ? "/api/v5/video" : "/api/v2/video";
  return prefix + assetPath(item.path);
}

export function publicDownloadPath(path: string) {
  return "/api/public/download" + assetPath(path);
}

function assetPath(path: string) {
  return normalizeRootPath(path).slice(5).split("/").map(encodeURIComponent).join("/");
}

export function publicItem(value: PseudoItem, proxy = false) {
  const { id: _id, url, sub, ...item } = value;
  return {
    ...item,
    url: publicPlaybackPath({ ...item, url }, proxy),
    download: item.kind === "html" ? undefined : proxy ? publicDownloadPath(item.path) : url,
    movi: item.kind === "video" && isMovi(item.name, url),
    sub: Boolean(sub)
  };
}

export function listItems(items: PseudoItem[], path = "/root", query = "", proxy = false) {
  const current = normalizeRootPath(path);
  const search = query.trim().slice(0, 100);
  const lower = search.toLocaleLowerCase();
  const nodes = new Map<string, { name: string; path: string; isDir: boolean; kind?: PseudoKind; updatedAt?: string; size?: number; download?: string }>();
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
        nodes.set(pointer, { name: folder, path: pointer, isDir: true, updatedAt: latest > item.updatedAt ? latest : item.updatedAt });
      }
    }
    if ((!parts.length || lower) && matches(item.name || name)) {
      nodes.set(item.path, {
        name: item.name || name,
        path: item.path,
        isDir: false,
        kind: item.kind,
        updatedAt: item.updatedAt,
        size: item.size,
        download: item.kind === "html" ? undefined : proxy ? publicDownloadPath(item.path) : item.url
      });
    }
  }
  const results = [...nodes.values()].sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, "zh-CN") || a.path.localeCompare(b.path));
  return { path: current, query: search, exists, items: lower ? results.slice(0, 300) : results, truncated: Boolean(lower && results.length > 300) };
}

function webUrl(value: string, label: string) {
  if (!value.trim()) return undefined;
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol)) return url.href;
  } catch { /* handled below */ }
  throw new Error(label + " must be an HTTP or HTTPS URL.");
}

function invalidPart(part: string) {
  return !part || part === "." || part === ".." || /[\\/\u0000-\u001f\u007f]/.test(part);
}

function sizeFromHeaders(headers: Headers) {
  const rangeTotal = headers.get("content-range")?.match(/\/\s*(\d+)\s*$/)?.[1];
  const length = rangeTotal ?? headers.get("content-length");
  if (!length || !/^\d+$/.test(length)) return undefined;
  const size = Number(length);
  return Number.isSafeInteger(size) && size >= 0 ? size : undefined;
}

async function probeSize(url: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    let response = await fetch(url, { method: "HEAD", redirect: "follow", signal: controller.signal });
    let size = sizeFromHeaders(response.headers);
    if (size !== undefined) {
      await response.body?.cancel().catch(() => {});
      return size;
    }

    // Some origins reject HEAD. A one-byte ranged GET still exposes the
    // total size through Content-Range without downloading the media body.
    response = await fetch(url, {
      method: "GET",
      headers: { range: "bytes=0-0" },
      redirect: "follow",
      signal: controller.signal
    });
    size = sizeFromHeaders(response.headers);
    await response.body?.cancel().catch(() => {});
    return size;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
}

export async function createItem(env: AppEnv, input: {
  folder: string; name: string; url: string; kind: string; description: string; sub: string;
}) {
  requireWritable(env);
  requireDatabase(env);
  if (input.kind !== "video" && input.kind !== "audio" && input.kind !== "html") throw new Error("Invalid item type.");
  // The API takes a public directory. An actual subdirectory called 'root' remains valid.
  const folderParts = input.folder.trim().split("/").filter(Boolean);
  const name = input.name.trim();
  if (invalidPart(name) || folderParts.some(invalidPart) || name.length > 180 || input.folder.length > 1000) {
    throw new Error("Enter a valid folder and file name.");
  }
  const path = "/root/" + [...folderParts, name].join("/");
  encodeURI(path); // reject invalid Unicode before persisting
  if (reservedMountPath(path)) throw new Error("This path is reserved by RP Lite.");
  const kind = input.kind;
  const url = kind === "html" ? "" : webUrl(input.url, "Media URL") ?? "";
  const description = kind === "html" ? input.description.trim() : undefined;
  const sub = kind === "video" ? webUrl(input.sub, "Subtitle URL") : undefined;
  if (kind === "html" ? !description : !url) throw new Error(kind === "html" ? "HTML is required." : "Media URL is required.");
  const items = await allItems(env);
  const previous = items.find((item) => item.path === path);
  if (items.some((item) => item.path.startsWith(path + "/") || path.startsWith(item.path + "/"))) {
    throw new Error("This path conflicts with a mounted file or folder.");
  }
  const now = new Date().toISOString();
  const measuredSize = kind === "html" ? undefined : await probeSize(url);
  const size = measuredSize ?? (previous?.url === url ? previous.size : undefined);
  const item: PseudoItem = {
    id: previous?.id ?? crypto.randomUUID(),
    path, name, url, kind, description, sub, size,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now
  };
  const db = requireDatabase(env);
  await ensureLiteTable(db);
  const result = await db.prepare(
    "INSERT INTO rp_pseudo_links (" + liteColumns + ") " +
    "SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM rp_pseudo_links WHERE " +
    "substr(path, 1, length(?) + 1) = ? || '/' OR substr(?, 1, length(path) + 1) = path || '/') " +
    "ON CONFLICT(path) DO UPDATE SET name = excluded.name, url = excluded.url, kind = excluded.kind, " +
    "description = excluded.description, sub = excluded.sub, size = excluded.size, updated_at = excluded.updated_at"
  ).bind(item.id, name, path, url, kind, description ?? null, sub ?? null, size ?? null, item.createdAt, now, path, path, path).run();
  if (!result.meta.changes) throw new Error("This path conflicts with a mounted file or folder.");
  return item;
}

export async function deleteItem(env: AppEnv, id: string) {
  requireWritable(env);
  const db = requireDatabase(env);
  const item = (await allItems(env)).find((candidate) => candidate.id === id);
  if (!item) return false;
  await ensureLiteTable(db);
  await db.prepare("DELETE FROM rp_pseudo_links WHERE id = ?").bind(id).run();
  return true;
}

export { normalizeRootPath, parentPath };
