import { defineMiddleware } from "astro:middleware";

export const onRequest = defineMiddleware(async (context, next) => {
  const response = await next();
  const headers = response.headers;
  if (!headers.has("x-content-type-options")) headers.set("x-content-type-options", "nosniff");
  if (!headers.has("referrer-policy")) headers.set("referrer-policy", "strict-origin-when-cross-origin");
  if (!headers.has("permissions-policy")) {
    headers.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  }
  const forwarded = context.request.headers.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase();
  if (context.url.protocol === "https:" || forwarded === "https") {
    headers.set("strict-transport-security", "max-age=31536000");
  }
  return response;
});
