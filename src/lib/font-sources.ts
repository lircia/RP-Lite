export const githubFontRoot = "https://raw.githubusercontent.com/lircia/RP-Re_Player/main/public/fonts/";
export const googleCss = "https://fonts.googleapis.com/css2";

export function fontSource(value: string): URL | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return;
    if (url.href.startsWith(githubFontRoot) && !url.search) {
      const relative = url.pathname.split("/").slice(5).map(decodeURIComponent);
      if (relative.some((part) => !part || part === "." || part === ".." || /[\\/\u0000-\u001f]/.test(part))) return;
      if (/\.(woff2?|otf|ttf|ttc)$/i.test(relative.at(-1) ?? "")) return url;
    }
    if (url.origin === "https://fonts.googleapis.com" && url.pathname === "/css2") return url;
    if (url.origin === "https://fonts.gstatic.com" && /\.(woff2?|otf|ttf)$/i.test(url.pathname)) return url;
  } catch { /* URL or encoding is invalid */ }
}

export function fontProxyUrl(source: string) {
  return "/api/public/font?url=" + encodeURIComponent(source);
}
