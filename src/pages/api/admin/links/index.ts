import type { APIRoute } from "astro";
import { getEnv, json, jsonError } from "@lib/cloudflare";
import { isAdmin, sameOrigin } from "@lib/admin";
import { adminItem, allItems, createItem } from "@lib/catalog";
import { mediaKind } from "@lib/mount-path";

export const GET: APIRoute = async (context) => {
  const env = await getEnv(context);
  if (!(await isAdmin(context.request, env))) return jsonError("Admin login is required.", 401);

  const items = (await allItems(env)).map(adminItem);
  return json({ ok: true, items }, { headers: { "cache-control": "no-store" } });
};

export const POST: APIRoute = async (context) => {
  if (!sameOrigin(context.request)) return jsonError("Cross-origin admin requests are not allowed.", 403);
  const env = await getEnv(context);
  if (!(await isAdmin(context.request, env))) return jsonError("Admin login is required.", 401);
  if (env.VER === "full") return jsonError("The full database is read-only.", 403);

  const body = await context.request.json().catch(() => null) as Record<string, unknown> | null;
  const input = (key: string) => typeof body?.[key] === "string" ? body[key] : "";
  if (input("kind") === "html") return jsonError("Only video and audio items can be mounted.", 400);
  const kind = mediaKind(input("name"), input("url"));
  try {
    const item = await createItem(env, {
      folder: input("folder") || "/",
      name: input("name"),
      url: input("url"),
      kind,
      subtitles: [input("sub"), input("sub2"), input("sub3")],
      h5: kind === "video" && (body?.h5 === true || body?.h5 === "true")
    });
    return json({ ok: true, item: adminItem(item) });
  } catch (error) {
    return jsonError("Create failed.", 400, error instanceof Error ? error.message : error);
  }
};
