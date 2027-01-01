import type { AppEnv } from "./cloudflare";

const COOKIE_NAME = "rp_admin";
export const ADMIN_TOKEN_TTL_SECONDS = 7200;

function passwordOf(env: AppEnv) {
  return typeof env.P === "string" ? env.P : "";
}

function base64url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function digest(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return new Uint8Array(hash);
}

async function equalText(left: string, right: string) {
  const [a, b] = await Promise.all([digest(left), digest(right)]);
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

async function signature(env: AppEnv, payload: string) {
  const password = passwordOf(env);
  if (!password) return "";
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const value = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return base64url(new Uint8Array(value));
}

function cookieValue(request: Request, name: string) {
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return "";
    }
  }
  return "";
}

function secureCookie(request: Request) {
  return new URL(request.url).protocol === "https:" ? "; Secure" : "";
}

export async function adminToken(env: AppEnv, now = Math.floor(Date.now() / 1000)) {
  const issuedAt = Math.floor(now);
  const expiresAt = issuedAt + ADMIN_TOKEN_TTL_SECONDS;
  const payload = `v2.${issuedAt}.${expiresAt}`;
  const signed = await signature(env, payload);
  return signed ? `${payload}.${signed}` : "";
}

export function hasAdminPassword(env: AppEnv) {
  return passwordOf(env) !== "";
}

export async function verifyPassword(env: AppEnv, password: string) {
  const configured = passwordOf(env);
  if (!configured || typeof password !== "string") return false;
  return equalText(configured, password);
}

export async function isAdmin(request: Request, env: AppEnv) {
  if (!passwordOf(env)) return false;
  const token = cookieValue(request, COOKIE_NAME);
  const match = token.match(/^v2\.(\d{1,12})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/);
  if (!match) return false;

  const issuedAt = Number(match[1]);
  const expiresAt = Number(match[2]);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt)) return false;
  if (expiresAt - issuedAt !== ADMIN_TOKEN_TTL_SECONDS) return false;
  if (issuedAt > now + 60 || expiresAt <= now) return false;

  const payload = `v2.${match[1]}.${match[2]}`;
  const expected = await signature(env, payload);
  if (!expected) return false;
  return equalText(match[3], expected);
}

export async function adminCookie(env: AppEnv, request: Request) {
  const token = await adminToken(env);
  if (!token) throw new Error("Admin password is not configured.");
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ADMIN_TOKEN_TTL_SECONDS}${secureCookie(request)}`;
}

export function clearAdminCookie(request: Request) {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureCookie(request)}`;
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}
