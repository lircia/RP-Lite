import type { APIContext } from "astro";
import { env as cloudflareEnv } from "cloudflare:workers";

export type MoonTheme = "sky" | "gone";

export interface AppEnv {
  VER: "lite" | "full";
  P?: string;
  D1?: D1Database;
  DB?: D1Database;
  Proxy: boolean;
  T: string;
  LT: string;
  I: string;
  Moon: MoonTheme;
}

type RawBindings = {
  VER?: unknown;
  P?: unknown;
  D1?: unknown;
  DB?: unknown;
  Proxy?: unknown;
  T?: unknown;
  LT?: unknown;
  I?: unknown;
  Moon?: unknown;
};

function configuredString(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function configuredMoon(value: unknown): MoonTheme {
  if (value === undefined || value === null || value === "") return "sky";
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "sky" || normalized === "gone") return normalized;
  }
  throw new Error("Moon must be sky or gone.");
}

function configuredProxy(value: unknown) {
  if (value === undefined || value === null || value === "") return false;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  throw new Error("Proxy must be true or false.");
}

export async function getEnv(_context: APIContext): Promise<AppEnv> {
  const bindings = cloudflareEnv as unknown as RawBindings;
  const modeValue = bindings.VER ?? import.meta.env.VER;
  const mode = (typeof modeValue === "string" ? modeValue.trim().toLowerCase() : "") || "lite";
  if (mode !== "lite" && mode !== "full") throw new Error("VER must be lite or full.");
  const password = bindings.P ?? import.meta.env.P;
  return {
    VER: mode,
    P: typeof password === "string" ? password : undefined,
    D1: bindings.D1 as D1Database | undefined,
    DB: bindings.DB as D1Database | undefined,
    Proxy: configuredProxy(bindings.Proxy ?? import.meta.env.Proxy),
    T: configuredString(bindings.T ?? import.meta.env.T, "Lite"),
    LT: configuredString(bindings.LT ?? import.meta.env.LT, "Lite"),
    I: configuredString(bindings.I ?? import.meta.env.I, "/favicon.png"),
    Moon: configuredMoon(bindings.Moon ?? import.meta.env.Moon)
  };
}

export function json(data: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function jsonError(message: string, status = 400, details?: unknown) {
  return json({ ok: false, error: message, details }, { status });
}
