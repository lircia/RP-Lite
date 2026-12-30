import type { APIRoute } from "astro";
import { getEnv, json, jsonError } from "@lib/cloudflare";
import { isAdmin } from "@lib/admin";
import { allItems, createItem } from "@lib/pseudo";
import { mediaKind } from "@lib/mount-path";

export const GET: APIRoute = async (context) => {
  const env = await getEnv(context);
  if (!(await isAdmin(context.request, env))) return jsonError("Admin login is required.", 401);

  const items = (await allItems(env)).map(({ id, name, path, kind }) => ({ id, name, path, kind }));
  return json({ ok: true, items }, { headers: { "cache-control": "no-store" } });
};

export const POST: APIRoute = async (context) => {
  const env = await getEnv(context);
  if (!(await isAdmin(context.request, env))) return jsonError("Admin login is required.", 401);

  if (env.VER !== "lite") return jsonError("The full database is read-only.", 403);
  const body = await context.request.json().catch(() => null) as Record<string, unknown> | null;
  const input = (key: string) => typeof body?.[key] === "string" ? body[key] : "";
  try {
    const item = await createItem(env, {
      folder: input("folder") || "/",
      name: input("name"),
      url: input("url"),
      kind: input("kind") === "html" ? "html" : mediaKind(input("name"), input("url")),
      description: input("description"),
      sub: input("sub")
    });
    return json({ ok: true, item });
  } catch (error) {
    return jsonError("Create failed.", 400, error instanceof Error ? error.message : error);
  }
};
