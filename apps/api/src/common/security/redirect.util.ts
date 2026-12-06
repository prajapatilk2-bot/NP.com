import { auditSink } from "./security-audit.hook";

const originHost = (u?: string) => { try { return u ? new URL(u).hostname : null; } catch { return null; } };

/**
 * Open-redirect protection: only a relative path (not `//…`, not `/\…`) or an absolute URL whose hostname matches
 * STOREFRONT_URL / ADMIN_URL is returned; anything else logs OPEN_REDIRECT_BLOCKED and yields "/".
 */
export function validateRedirectUrl(url: unknown, ip?: string): string {
  if (typeof url !== "string" || !url) return "/";
  if (/[\u0000-\u001f\\]/.test(url)) { auditSink("OPEN_REDIRECT_BLOCKED", { ip, metadata: { url: url.slice(0, 200) } }); return "/"; }
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  try {
    const u = new URL(url);
    const allowed = [originHost(process.env.STOREFRONT_URL), originHost(process.env.ADMIN_URL)].filter(Boolean);
    if ((u.protocol === "http:" || u.protocol === "https:") && allowed.includes(u.hostname)) return url;
  } catch { /* fall through */ }
  auditSink("OPEN_REDIRECT_BLOCKED", { ip, metadata: { url: url.slice(0, 200) } });
  return "/";
}
