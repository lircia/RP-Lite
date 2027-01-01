const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const blockedHostSuffixes = [".localhost", ".local", ".internal", ".home.arpa"];
const blockedHosts = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata",
  "instance-data",
  "instance-data.ec2.internal"
]);

function blockedIpv4(hostname: string) {
  const parts = hostname.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part))) return false;
  const octets = parts.map(Number);
  if (octets.some((part) => part > 255)) return true;
  const [a, b] = octets;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51) ||
    (a === 203 && b === 0) ||
    a >= 224
  );
}

function blockedIpv6(hostname: string) {
  const value = hostname.toLowerCase();
  if (value === "::" || value === "::1") return true;
  if (/^(?:fc|fd|fe8|fe9|fea|feb)/.test(value)) return true;
  if (/^::ffff:(?:127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(value)) return true;
  return false;
}

export function publicHttpUrl(value: string | URL) {
  let url: URL;
  try {
    url = value instanceof URL ? new URL(value.href) : new URL(value);
  } catch {
    throw new Error("URL is invalid.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("URL must use HTTP or HTTPS.");
  if (url.username || url.password) throw new Error("URL credentials are not allowed.");

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname || blockedHosts.has(hostname) || blockedHostSuffixes.some((suffix) => hostname.endsWith(suffix))) {
    throw new Error("URL host is not publicly routable.");
  }
  if (blockedIpv4(hostname) || (hostname.includes(":") && blockedIpv6(hostname))) {
    throw new Error("URL host is not publicly routable.");
  }
  return url;
}

export function isRedirect(status: number) {
  return redirectStatuses.has(status);
}

export async function fetchPublicResponse(
  input: string | URL,
  init: RequestInit = {},
  options: { redirects?: number; timeoutMs?: number; validate?: (url: URL) => void } = {}
) {
  let current = publicHttpUrl(input);
  options.validate?.(current);
  const maxRedirects = options.redirects ?? 5;
  const signal = options.timeoutMs
    ? AbortSignal.any([init.signal ?? new AbortController().signal, AbortSignal.timeout(options.timeoutMs)])
    : init.signal;

  for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
    const response = await fetch(current, { ...init, redirect: "manual", signal });
    if (!isRedirect(response.status)) return response;
    const location = response.headers.get("location");
    await response.body?.cancel().catch(() => {});
    if (!location) throw new Error("Upstream redirect has no location.");
    if (redirects === maxRedirects) throw new Error("Upstream redirected too many times.");
    current = publicHttpUrl(new URL(location, current));
    options.validate?.(current);
  }
  throw new Error("Upstream redirected too many times.");
}

export async function readLimitedBody(response: Response, maximumBytes: number) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > maximumBytes) {
    await response.body?.cancel().catch(() => {});
    throw new Error("Upstream response is too large.");
  }
  if (!response.body) return new Uint8Array();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) throw new Error("Upstream response is too large.");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function fetchPublicBody(
  input: string | URL,
  init: RequestInit = {},
  options: { redirects?: number; timeoutMs?: number; maximumBytes: number }
) {
  const response = await fetchPublicResponse(input, init, options);
  const body = await readLimitedBody(response, options.maximumBytes);
  return { response, body };
}
