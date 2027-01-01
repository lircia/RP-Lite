import type { APIRoute } from "astro";
import { getEnv, json, jsonError } from "@lib/cloudflare";
import { allItems, itemsUnder, listItems } from "@lib/catalog";

export const POST: APIRoute = async (context) => {
  const env = await getEnv(context);
  const body = (await context.request.json().catch(() => ({}))) as Record<string, any>;

  try {
    const path = typeof body.path === "string" ? body.path : "/root";
    const query = typeof body.q === "string" ? body.q : "";
    const result = listItems(await (query.trim() ? allItems(env) : itemsUnder(env, path)), path, query, env.Proxy);
    if (!result.exists) return jsonError("Folder was not found.", 403);
    return json({ ok: true, ...result });
  } catch (error) {
    return jsonError("List failed.", 500, error instanceof Error ? error.message : error);
  }
};
