import { scrub } from "../../modules/integrations/integrations.util";

export class ProviderHttpError extends Error {
  constructor(public readonly status: number, message: string, public readonly body?: unknown) { super(message); }
}

const REDACT = /(authkey|authorization|x-client-secret|x-client-id|apikey|api_key|X-AiSensy-Project-API-Pwd|auth_token|secret|hash)(["'=:\s]+)[A-Za-z0-9_\-.~+/=]{6,}/gi;
export const scrubProvider = (s: string): string => scrub(s).replace(REDACT, "$1$2[redacted]");

/**
 * TEST ONLY: with PROVIDER_MOCK_BASE_URL set (ignored in production) every provider call goes to
 * `${mock}/${original-host}${path}` so the test-suite can assert payload shapes without real credentials.
 */
export function providerUrl(url: string): string {
  const mock = process.env.NODE_ENV === "production" ? "" : (process.env.PROVIDER_MOCK_BASE_URL ?? "").replace(/\/$/, "");
  if (!mock) return url;
  const u = new URL(url);
  return `${mock}/${u.host}${u.pathname}${u.search}`;
}

export interface HttpOpts {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  json?: unknown;
  form?: Record<string, string>;
  query?: Record<string, string>;
  timeoutMs?: number;
}

/** HTTPS call with a timeout. Never logs the URL/credentials; errors carry a scrubbed message. */
export async function httpRequest(url: string, o: HttpOpts = {}): Promise<{ status: number; json: unknown; text: string }> {
  const q = o.query ? `${url.includes("?") ? "&" : "?"}${new URLSearchParams(o.query).toString()}` : "";
  const headers: Record<string, string> = { Accept: "application/json", ...(o.headers ?? {}) };
  let body: string | undefined;
  if (o.json !== undefined) { headers["Content-Type"] ??= "application/json"; body = JSON.stringify(o.json); }
  else if (o.form) { headers["Content-Type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(o.form).toString(); }
  let res: Response;
  try {
    res = await fetch(providerUrl(url + q), { method: o.method ?? (body ? "POST" : "GET"), headers, body, signal: AbortSignal.timeout(o.timeoutMs ?? 10_000) });
  } catch (e) {
    throw new ProviderHttpError(0, scrubProvider(`network error: ${(e as Error).name === "TimeoutError" ? "timed out" : (e as Error).message}`));
  }
  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!res.ok) throw new ProviderHttpError(res.status, scrubProvider(`HTTP ${res.status}: ${text.slice(0, 300)}`), json);
  return { status: res.status, json, text };
}
