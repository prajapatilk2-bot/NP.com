import { hasAdConsent } from "./consent";

export interface AdCookies { fbp?: string; fbc?: string; ttclid?: string }

const SAFE = /^[\w.\-%]{1,200}$/;
const cookie = (name: string): string | undefined => {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  const v = m?.[1];
  return v && SAFE.test(v) ? v : undefined;
};

/** _fbp / _fbc / ttclid (fbc is rebuilt from ?fbclid= when the cookie is not set yet). Never throws. */
export function readAdCookies(): AdCookies {
  try {
    if (typeof document === "undefined") return {};
    const q = new URLSearchParams(window.location.search);
    const fbclid = q.get("fbclid");
    const out: AdCookies = { fbp: cookie("_fbp"), fbc: cookie("_fbc") ?? (fbclid && SAFE.test(fbclid) ? `fb.1.${Date.now()}.${fbclid}` : undefined), ttclid: cookie("ttclid") ?? (SAFE.test(q.get("ttclid") ?? "") ? (q.get("ttclid") as string) : undefined) };
    return Object.fromEntries(Object.entries(out).filter(([, v]) => v)) as AdCookies;
  } catch {
    return {};
  }
}

/** Value for the X-Ad-Cookies header, or null when the visitor has not allowed ad cookies (then the header is not sent at all). */
export function adCookiesHeader(): string | null {
  try {
    if (typeof window === "undefined" || !hasAdConsent()) return null;
    return JSON.stringify(readAdCookies());
  } catch {
    return null;
  }
}
