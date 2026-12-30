import type { APIRoute } from "astro";
import { getEnv, json, jsonError } from "@lib/cloudflare";
import { allItems, listItems } from "@lib/pseudo";

export const POST: APIRoute = async (context) => {
  const env = await getEnv(context);
  const body = (await context.request.json().catch(() => ({}))) as Record<string, any>;

  try {
    const result = listItems(await allItems(env), body.path || "/root", typeof body.q === "string" ? body.q : "", env.Proxy);
    if (!result.exists) return jsonError("Folder was not found.", 403);
    return json({ ok: true, ...result });
  } catch (error) {
    return jsonError("List failed.", 500, error instanceof Error ? error.message : error);
  }
};
