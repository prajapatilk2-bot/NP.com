import { createHmac, timingSafeEqual } from "node:crypto";
import { TRACK } from "../shipping.constants";
import { ProviderError } from "./shipping-provider.interface";

/** JSON/text request with timeout. Throws ProviderError (message never contains headers/credentials). */
export async function httpRequest(method: string, url: string, opts: { headers?: Record<string, string>; json?: unknown; form?: Record<string, string>; timeoutMs?: number } = {}): Promise<{ status: number; data: any }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const headers: Record<string, string> = { Accept: "application/json", ...(opts.headers ?? {}) };
  let body: string | undefined;
  if (opts.json !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(opts.json); }
  else if (opts.form) { headers["Content-Type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(opts.form).toString(); }
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000) });
  } catch (e) {
    throw new ProviderError(`network error: ${(e as Error).name === "TimeoutError" ? "timed out" : (e as Error).message}`.slice(0, 300), 0);
  }
  const text = await res.text();
  let data: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  try { data = text ? JSON.parse(text) : null; } catch { data = text ? { raw: text.slice(0, 1000) } : null; }
  if (!res.ok) throw new ProviderError(`HTTP ${res.status}: ${text.slice(0, 300)}`, res.status);
  return { status: res.status, data };
}

export function safeEq(a: string, b: string): boolean {
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export const hmacHex = (secret: string, data: Buffer | string) => createHmac("sha256", secret).update(data).digest("hex");
export const hmacBase64 = (secret: string, data: Buffer | string) => createHmac("sha256", secret).update(data).digest("base64");

export const header = (headers: Record<string, string | string[] | undefined> | undefined, name: string): string | undefined => {
  const v = headers?.[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

/** Maps free-text courier status to our vocabulary. Order matters: RTO before DELIVERED, NDR before IN_TRANSIT. */
export function classifyStatus(raw: string): { status: string; isNdr: boolean; isDelivered: boolean; isRto: boolean } {
  const s = raw.toLowerCase();
  const out = (status: string, f: Partial<{ isNdr: boolean; isDelivered: boolean; isRto: boolean }> = {}) => ({ status, isNdr: false, isDelivered: false, isRto: false, ...f });
  if (/rto|return to origin|returned to origin|return(ed)? to (seller|shipper)/.test(s)) {
    return /deliver|received|reached/.test(s) && !/in transit|initiated|out for/.test(s) ? out(TRACK.RTO_DELIVERED, { isRto: true }) : out(TRACK.RTO_INITIATED, { isRto: true });
  }
  if (/undelivered|ndr|not delivered|delivery attempt(ed)? failed|failed delivery|customer (not available|refused)|consignee (not available|refused)|address (incorrect|not found)/.test(s)) return out(TRACK.NDR, { isNdr: true });
  if (/out for delivery|out-for-delivery|dispatched for delivery/.test(s)) return out(TRACK.OUT_FOR_DELIVERY);
  if (/^delivered|\bdelivered\b/.test(s)) return out(TRACK.DELIVERED, { isDelivered: true });
  if (/cancel/.test(s)) return out(TRACK.CANCELLED);
  if (/picked up|pickup done|pickup completed|shipped|manifest/.test(s) && !/in transit/.test(s)) return out(TRACK.PICKED_UP);
  return out(TRACK.IN_TRANSIT);
}

export function pick(obj: any, path?: string): any { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!path) return obj;
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export const toDate = (v: unknown, fallback = new Date()): Date => {
  const d = v ? new Date(String(v).includes(" ") && !String(v).includes("T") ? String(v).replace(" ", "T") : String(v)) : fallback;
  return Number.isNaN(d.getTime()) ? fallback : d;
};
