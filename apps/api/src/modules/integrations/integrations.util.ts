import { createHash } from "node:crypto";

export const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
/** SHA-256 of the trimmed, lowercased value; undefined when empty so nothing is sent. */
export const hashPii = (v?: string | null): string | undefined => {
  const t = v?.trim().toLowerCase();
  return t ? sha256(t) : undefined;
};

/** Digits with country code. A bare 10-digit number is treated as Indian (91); a leading 0 is dropped. */
export function phoneDigits(raw?: string | null, defaultCc = "91"): string | undefined {
  let d = raw?.replace(/\D/g, "") ?? "";
  if (!d) return undefined;
  d = d.replace(/^0+/, "");
  if (d.length === 10) d = defaultCc + d;
  return d.length >= 8 ? d : undefined;
}
/** Meta: digits incl. country code. Google / TikTok: E.164 ("+" + digits). Both are hashed. */
export const hashPhone = (raw?: string | null, e164 = false): string | undefined => {
  const d = phoneDigits(raw);
  return d ? sha256(e164 ? `+${d}` : d) : undefined;
};

/** Removes anything that looks like a credential from an error string before it is stored or shown. */
export const scrub = (s: string): string =>
  s.replace(/(access_token|api_secret|developer-token|client_secret|refresh_token|Access-Token|Bearer)([=:"\s]+)[A-Za-z0-9_\-.~+/]{8,}/gi, "$1$2[redacted]").slice(0, 500);

export class IntegrationHttpError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

/** JSON POST with a timeout. Throws IntegrationHttpError (scrubbed message) for non-2xx and for network failures. Never logs the URL. */
export async function postJson(url: string, body: unknown, headers: Record<string, string> = {}, timeoutMs = 10_000): Promise<{ status: number; json: unknown }> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new IntegrationHttpError(0, scrub(`network error: ${(e as Error).name === "TimeoutError" ? "timed out" : (e as Error).message}`));
  }
  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text ? { raw: text.slice(0, 500) } : null; }
  if (!res.ok) throw new IntegrationHttpError(res.status, scrub(`HTTP ${res.status}: ${text.slice(0, 300)}`));
  return { status: res.status, json };
}

const COOKIE_RE = /^[\w.\-%]{1,200}$/;
/**
 * Parses the X-Ad-Cookies header ({ fbp?, fbc?, ttclid? } as JSON). Returns null when the header is absent or invalid —
 * the storefront only sends it for visitors who consented to advertising cookies, so null means "no ad consent".
 */
export function parseAdCookies(header?: string): { fbp?: string; fbc?: string; ttclid?: string } | null {
  if (!header || header.length > 1000) return null;
  try {
    const j = JSON.parse(header) as Record<string, unknown>;
    if (typeof j !== "object" || j === null || Array.isArray(j)) return null;
    const pick = (k: string) => (typeof j[k] === "string" && COOKIE_RE.test(j[k] as string) ? (j[k] as string) : undefined);
    return { fbp: pick("fbp"), fbc: pick("fbc"), ttclid: pick("ttclid") };
  } catch { return null; }
}
