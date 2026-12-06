/**
 * First-party UTM capture. Values come ONLY from the landing URL's utm_* params — never inferred from referrers or anything else.
 * Stored in sessionStorage ("np_utm") and sent with the order so the admin can attribute revenue.
 */
export interface Utm { source?: string; medium?: string; campaign?: string; content?: string; term?: string; capturedAt?: string }
const KEY = "np_utm";
const FIELDS = [["source", "utm_source"], ["medium", "utm_medium"], ["campaign", "utm_campaign"], ["content", "utm_content"], ["term", "utm_term"]] as const;

/** Reads utm_* from the current URL. Only overwrites what's stored when the URL actually carries new params. */
export function captureUtm(): void {
  try {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const found: Utm = {};
    for (const [k, param] of FIELDS) {
      const v = sp.get(param)?.trim().slice(0, 150);
      if (v) found[k] = v;
    }
    if (Object.keys(found).length === 0) return;
    window.sessionStorage.setItem(KEY, JSON.stringify({ ...found, capturedAt: new Date().toISOString() }));
  } catch { /* storage blocked — attribution is best-effort */ }
}

export function getUtm(): Utm | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const u = JSON.parse(raw) as Utm;
    return u && typeof u === "object" ? u : null;
  } catch { return null; }
}

export function clearUtm(): void {
  try { if (typeof window !== "undefined") window.sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}

/** The order payload shape (no capturedAt); undefined when nothing was captured. */
export function utmForOrder(): { source?: string; medium?: string; campaign?: string; content?: string; term?: string } | undefined {
  const u = getUtm();
  if (!u) return undefined;
  const { capturedAt: _c, ...rest } = u; // eslint-disable-line @typescript-eslint/no-unused-vars
  return Object.keys(rest).length ? rest : undefined;
}
