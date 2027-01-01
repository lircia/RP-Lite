import type { CatalogItem } from "./catalog";
import { parentPath } from "./mount-path";

const groups = ["Nekomoe kissaten", "Anti-DEI", "Sakurato", "LoliHouse", "Nix-Raws", "星塔汉化组", "Ani"];
const canonicalTags = new Map(groups.map((group) => [group.toLowerCase(), "[" + group + "]"]));
export const virtualGroups = new Set(canonicalTags.values());

export function fullVideoTag(item: CatalogItem) {
  if (item.kind !== "video") return;
  for (const [, name] of item.name.matchAll(/\[([^\]]+)\]/g)) {
    const tag = canonicalTags.get(name.trim().toLowerCase());
    if (tag) return tag;
  }
}

export function groupFullVideos(items: CatalogItem[]) {
  const occupied = new Set(items.map(({ path }) => path));
  const occupiedDirs = new Set<string>();
  const tagsByPath = new Map<string, string>();
  const folders = new Map<string, Set<string>>();
  for (const item of items) {
    const parent = parentPath(item.path);
    for (let path = parent; !occupiedDirs.has(path); path = parentPath(path)) {
      occupiedDirs.add(path);
      if (path === "/root") break;
    }
    const tag = fullVideoTag(item);
    if (!tag) continue;
    const folderTags = folders.get(parent) ?? new Set<string>();
    folderTags.add(tag);
    folders.set(parent, folderTags);
    tagsByPath.set(item.path, tag);
  }
  return items.map((item) => {
    const tag = tagsByPath.get(item.path);
    const parent = parentPath(item.path);
    if (!tag || (folders.get(parent)?.size ?? 0) < 2) return item;
    const folder = parent + "/" + tag;
    const path = folder + item.path.slice(parent.length);
    if (occupied.has(folder) || occupied.has(path) || occupiedDirs.has(path)) return item;
    return { ...item, path };
  });
}
