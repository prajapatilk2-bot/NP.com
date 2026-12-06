import { BadRequestException } from "@nestjs/common";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { auditSink } from "./security-audit.hook";

export const SSRF_MESSAGE = "Invalid URL: private or reserved addresses not allowed";
const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata", "ip6-localhost", "ip6-loopback"]);

/** True for private / loopback / link-local / reserved IPv4 and IPv6 literals. */
export function isPrivateIp(ip: string): boolean {
  const v = ip.replace(/^\[|\]$/g, "").toLowerCase();
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIp(mapped[1]!);
  if (isIP(v) === 4) {
    const [a, b] = v.split(".").map(Number) as [number, number];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (isIP(v) === 6) return v === "::1" || v === "::" || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || v.startsWith("::ffff:");
  return false;
}

/** Non-production escape hatch for local mock servers (e.g. the shipping test's 127.0.0.1 provider). Ignored in production. */
function devAllowed(host: string, port: string): boolean {
  if (process.env.NODE_ENV === "production") return false;
  const list = (process.env.SSRF_DEV_ALLOWLIST ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return list.includes(port ? `${host}:${port}` : host);
}

function block(url: string, reason: string, ctx?: { ip?: string; actor?: string }): never {
  auditSink("SSRF_BLOCKED", { actor: ctx?.actor, ip: ctx?.ip, metadata: { url: url.slice(0, 300), reason } });
  throw new BadRequestException(SSRF_MESSAGE);
}

/** Synchronous check (scheme, host literal, port). Returns the parsed URL. Throws BadRequestException + logs SSRF_BLOCKED. */
export function validateUrl(raw: string, ctx?: { ip?: string; actor?: string }): URL {
  let u: URL;
  try { u = new URL(raw); } catch { return block(String(raw), "unparseable", ctx); }
  if (u.protocol !== "http:" && u.protocol !== "https:") block(raw, "scheme", ctx);
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (devAllowed(host, u.port)) return u;
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".internal") || host === "169.254.169.254") block(raw, "host", ctx);
  if (isPrivateIp(host)) block(raw, "private-ip", ctx);
  if (u.port && u.port !== "80" && u.port !== "443") block(raw, "port", ctx);
  if (u.username || u.password) block(raw, "credentials", ctx);
  return u;
}

/** validateUrl + DNS resolution (defends against hostnames that resolve to private addresses). */
export async function validateUrlResolved(raw: string, ctx?: { ip?: string; actor?: string }): Promise<URL> {
  const u = validateUrl(raw, ctx);
  if (!isIP(u.hostname.replace(/^\[|\]$/g, ""))) {
    let addrs: Array<{ address: string }> = [];
    try { addrs = await lookup(u.hostname, { all: true }); } catch { return u; } // unresolvable → the fetch itself will fail
    if (addrs.some((a) => isPrivateIp(a.address))) block(raw, "resolves-private", ctx);
  }
  return u;
}

export interface SafeFetchOptions extends Omit<RequestInit, "redirect" | "signal"> {
  timeoutMs?: number;
  maxRedirects?: number;
  ctx?: { ip?: string; actor?: string };
}

/** fetch() with SSRF protection: 10 s timeout, ≤3 redirects, every hop re-validated (scheme/host/port/DNS). */
export async function safeFetch(raw: string, opts: SafeFetchOptions = {}): Promise<Response> {
  const { timeoutMs = 10_000, maxRedirects = 3, ctx, ...init } = opts;
  let current = raw;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const u = await validateUrlResolved(current, ctx);
    const res = await fetch(u, { ...init, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location")!, u).toString();
      continue;
    }
    return res;
  }
  throw new BadRequestException("Too many redirects");
}
