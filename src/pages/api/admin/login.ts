import type { APIRoute } from "astro";
import { getEnv, json, jsonError } from "@lib/cloudflare";
import { adminCookie, hasAdminPassword, sameOrigin, verifyPassword } from "@lib/admin";

export const POST: APIRoute = async (context) => {
  if (!sameOrigin(context.request)) return jsonError("Cross-origin admin requests are not allowed.", 403);
  const env = await getEnv(context);
  if (!hasAdminPassword(env)) {
    const response = jsonError("Admin password is not configured.", 503);
    response.headers.set("cache-control", "no-store");
    return response;
  }
  const body = (await context.request.json().catch(() => ({}))) as Record<string, unknown>;
  const password = typeof body.password === "string" ? body.password : "";

  if (!(await verifyPassword(env, password))) {
    const response = jsonError("Password is incorrect.", 401);
    response.headers.set("cache-control", "no-store");
    return response;
  }

  try {
    return json(
      { ok: true },
      {
        headers: {
          "cache-control": "no-store",
          "set-cookie": await adminCookie(env, context.request)
        }
      }
    );
  } catch {
    return jsonError("Admin password is not configured.", 503);
  }
};
