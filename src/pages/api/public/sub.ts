import type { APIRoute } from "astro";
import { getEnv, jsonError } from "@lib/cloudflare";
import { getItem } from "@lib/catalog";
import { fetchPublicResponse, readLimitedBody } from "@lib/upstream";

export const GET: APIRoute = async (context) => {
  const path = context.url.searchParams.get("path");
  if (!path) return jsonError("Path is required.", 400);
  const requestedTrack = Number(context.url.searchParams.get("track") || "0");
  const track = Number.isInteger(requestedTrack) && requestedTrack >= 0 ? requestedTrack : 0;

  const env = await getEnv(context);
  const item = await getItem(env, path);
  const subtitle = item?.subtitles[track];
  if (!subtitle) return jsonError("Subtitle was not found.", 404);

  try {
    const upstream = await fetchPublicResponse(subtitle, {
      headers: { accept: "text/plain,*/*;q=0.8" }
    }, { redirects: 5, timeoutMs: 8000 });
    if (!upstream.ok) {
      await upstream.body?.cancel().catch(() => {});
      return jsonError("Subtitle source failed.", 502);
    }
    // This is an upstream response safety cap only. User-provided subtitle URLs
    // and request bodies remain unlimited at the application layer.
    const body = await readLimitedBody(upstream, 10 * 1024 * 1024);
    return new Response(body, {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "public, max-age=300",
        "x-content-type-options": "nosniff"
      }
    });
  } catch {
    return jsonError("Subtitle source failed.", 502);
  }
};
