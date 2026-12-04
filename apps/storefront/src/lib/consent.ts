/**
 * Single source of truth for visitor consent (client-side). Everything that depends on consent — analytics identity, ad pixels,
 * X-Ad-Cookies, the X-Anonymous-ID header — reads it from here.
 *
 * WhatsApp marketing is deliberately its own flag: it is never granted by the cookie banner ("Accept All" leaves it false) and can
 * only be turned on by an explicit action elsewhere (checkout checkbox / profile).
 */
export interface ConsentState {
  analytics: boolean;
  marketingEmail: boolean;
  whatsappMarketing: boolean;
  /** epoch ms of the last choice; 0 = the visitor has not chosen yet (banner shows). */
  savedAt: number;
}
export type ConsentSource = "banner" | "checkout" | "profile";

const KEY = "np_consent";
const EVENT = "np:consent-changed";
const MAX_AGE_MS = 365 * 24 * 3600_000;
const ANON_KEY = "np_anon_id";
const DEFAULT_STATE: ConsentState = { analytics: false, marketingEmail: false, whatsappMarketing: false, savedAt: 0 };

export function getConsent(): ConsentState {
  if (typeof window === "undefined") return DEFAULT_STATE;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_STATE;
    const p = JSON.parse(raw) as Partial<ConsentState>;
    if (typeof p.savedAt !== "number" || Date.now() - p.savedAt > MAX_AGE_MS) return DEFAULT_STATE; // expired → ask again
    return { analytics: p.analytics === true, marketingEmail: p.marketingEmail === true, whatsappMarketing: p.whatsappMarketing === true, savedAt: p.savedAt };
  } catch {
    return DEFAULT_STATE;
  }
}

/** Merges, persists, notifies listeners, and records the choice server-side (fire-and-forget; never blocks or throws). */
export function setConsent(partial: Partial<Omit<ConsentState, "savedAt">>, source: ConsentSource = "banner"): ConsentState {
  const next: ConsentState = { ...getConsent(), ...partial, savedAt: Date.now() };
  if (typeof window === "undefined") return next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage blocked: the choice just won't persist */ }
  try { window.dispatchEvent(new CustomEvent(EVENT, { detail: next })); } catch { /* ignore */ }
  void import("./api/consent").then((m) => m.recordConsent(next, source, partial)).catch(() => undefined);
  return next;
}

export const CONSENT_EVENT = EVENT;
export const hasAnalyticsConsent = (): boolean => getConsent().analytics;
/** Ad pixels and ad cookies are part of "Analytics & Performance". */
export const hasAdConsent = hasAnalyticsConsent;
export const hasWhatsAppMarketingConsent = (): boolean => getConsent().whatsappMarketing;

/** The ID to send as X-Anonymous-ID: only once the visitor has accepted analytics; nothing is created or sent before that. */
export function anonymousIdForHeader(): string | null {
  try {
    if (typeof window === "undefined" || !hasAnalyticsConsent()) return null;
    let id = window.localStorage.getItem(ANON_KEY);
    if (!id) { id = crypto.randomUUID(); window.localStorage.setItem(ANON_KEY, id); }
    return id;
  } catch {
    return null; // storage blocked: simply no header
  }
}
