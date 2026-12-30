export type PseudoKind = "video" | "audio" | "html";

export function normalizeRootPath(path: string) {
  const normalized = "/" + String(path || "").replace(/\\/g, "/").split("/").filter(Boolean).join("/");
  if (normalized === "/") return "/root";
  return normalized === "/root" || normalized.startsWith("/root/") ? normalized : "/root" + normalized;
}

export function displayPath(path: string) {
  return path.replace(/^\/root(?=\/|$)/, "") || "/";
}

export function visitorUrl(path: string) {
  return displayPath(path).split("/").map(encodeURIComponent).join("/");
}

export function parentPath(path: string) {
  return path.slice(0, path.lastIndexOf("/")) || "/root";
}

export function mediaExtension(name: string, source = "") {
  let ext = name.trim().match(/\.([a-z\d]+)$/i)?.[1];
  if (!ext) {
    try { ext = new URL(source).pathname.match(/\.([a-z\d]+)$/i)?.[1]; } catch { /* URL may be incomplete */ }
  }
  return ext?.toLowerCase() ?? "";
}

export function isMovi(name: string, source = "") {
  return mediaExtension(name, source) !== "mp4";
}

export function mediaKind(name: string, source = ""): "video" | "audio" {
  return /^(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|wave|wma|aif|aiff|alac|ape|caf|ac3|mid|midi)$/.test(mediaExtension(name, source))
    ? "audio" : "video";
}

const reservedRoots = new Set(["api", "_astro", "favicon.png", "admin", "table", "setting", "re", "local", "tree", "setup"]);
export function reservedMountPath(path: string) {
  return reservedRoots.has(path.split("/")[2]?.toLowerCase());
}
