import type { APIRoute } from "astro";
import { json, jsonError } from "@lib/cloudflare";
import { clearAdminCookie, sameOrigin } from "@lib/admin";

export const POST: APIRoute = async (context) => {
  if (!sameOrigin(context.request)) return jsonError("Cross-origin admin requests are not allowed.", 403);
  return json(
    { ok: true },
    {
      headers: {
        "cache-control": "no-store",
        "set-cookie": clearAdminCookie(context.request)
      }
    }
  );
};
