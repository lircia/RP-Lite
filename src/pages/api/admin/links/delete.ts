import type { APIRoute } from "astro";
import { getEnv, json, jsonError } from "@lib/cloudflare";
import { isAdmin, sameOrigin } from "@lib/admin";
import { deleteItem } from "@lib/catalog";

export const POST: APIRoute = async (context) => {
  if (!sameOrigin(context.request)) return jsonError("Cross-origin admin requests are not allowed.", 403);
  const env = await getEnv(context);
  if (!(await isAdmin(context.request, env))) return jsonError("Admin login is required.", 401);
  if (env.VER === "full") return jsonError("The full database is read-only.", 403);

  const body = await context.request.json().catch(() => null) as { id?: unknown } | null;
  if (typeof body?.id !== "string" || !body.id) return jsonError("id is required.", 400);
  if (!(await deleteItem(env, body.id))) return jsonError("Item was not found.", 404);
  return json({ ok: true });
};
