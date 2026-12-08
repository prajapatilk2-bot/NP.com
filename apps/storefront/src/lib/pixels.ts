/**
 * Thin, defensive wrappers over the three browser pixels. Every call is wrapped in try/catch and is a no-op when the pixel is not
 * loaded (blocked, not configured, still loading), so a pixel can never affect the page.
 */
import { hasAdConsent } from "./consent";

const clean = (v: string | undefined) => (v && /^[\w-]{3,64}$/.test(v.trim()) ? v.trim() : "");
export const META_PIXEL_ID = clean(process.env.NEXT_PUBLIC_META_PIXEL_ID);
export const GA4_ID = clean(process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID);
export const GOOGLE_ADS_ID = clean(process.env.NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_ID);
export const GOOGLE_ADS_LABEL = clean(process.env.NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_LABEL);
export const TIKTOK_PIXEL_ID = clean(process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID);
export const PINTEREST_PIXEL_ID = clean(process.env.NEXT_PUBLIC_PINTEREST_PIXEL_ID);

type Fn = (...args: unknown[]) => void;
declare global {
  interface Window { fbq?: Fn; gtag?: Fn; ttq?: { track?: Fn; page?: Fn; load?: Fn }; pintrk?: Fn }
}
const live = () => typeof window !== "undefined" && hasAdConsent();

type Pixel = "meta" | "gtag" | "ttq" | "pin";
const READY: Record<Pixel, () => boolean> = {
  meta: () => typeof window.fbq === "function", gtag: () => typeof window.gtag === "function", ttq: () => typeof window.ttq?.track === "function", pin: () => typeof window.pintrk === "function",
};
const pending: { pixel: Pixel; run: () => void }[] = [];

/**
 * Pixels load with strategy="lazyOnload" (after the window load event), but events such as the product-page view fire on hydration —
 * before the snippets exist. Those events wait here (max 50) and are replayed in order by flushPixelQueue() once a snippet has run.
 */
function emit(pixel: Pixel, run: () => void): void {
  try {
    if (!live()) return;
    if (READY[pixel]()) run();
    else if (pending.length < 50) pending.push({ pixel, run });
  } catch { /* never affects the page */ }
}
export function flushPixelQueue(): void {
  try {
    const batch = pending.splice(0, pending.length);
    for (const e of batch) {
      try { if (READY[e.pixel]()) e.run(); else pending.push(e); } catch { /* one bad event must not stop the rest */ }
    }
  } catch { /* ignore */ }
}

/** True while queued events remain, or a configured pixel has not defined its API yet. */
export function pixelsStillLoading(): boolean {
  try {
    return pending.length > 0 || (!!META_PIXEL_ID && !READY.meta()) || (!!(GA4_ID || GOOGLE_ADS_ID) && !READY.gtag()) || (!!TIKTOK_PIXEL_ID && !READY.ttq()) || (!!PINTEREST_PIXEL_ID && !READY.pin());
  } catch { return false; }
}

/** `eventID` (4th argument) is what Meta uses to de-duplicate against the server-side CAPI event. */
export function fbqTrack(event: string, params: Record<string, unknown>, eventId?: string): void {
  if (META_PIXEL_ID) emit("meta", () => window.fbq?.("track", event, params, eventId ? { eventID: eventId } : undefined));
}
export function fbqPageView(): void {
  try { if (live() && META_PIXEL_ID) window.fbq?.("track", "PageView"); } catch { /* ignore */ }
}
export function gtagEvent(name: string, params: Record<string, unknown>): void {
  if (GA4_ID || GOOGLE_ADS_ID) emit("gtag", () => window.gtag?.("event", name, params));
}
export function ttqTrack(event: string, params: Record<string, unknown>, eventId?: string): void {
  if (TIKTOK_PIXEL_ID) emit("ttq", () => window.ttq?.track?.(event, params, eventId ? { event_id: eventId } : undefined));
}
export function ttqPage(): void {
  try { if (live() && TIKTOK_PIXEL_ID) window.ttq?.page?.(); } catch { /* ignore */ }
}

/** Pinterest Tag: pintrk('track', event, data). Silent no-op when the tag is not configured or not loaded. */
export function pintrkTrack(event: string, params?: Record<string, unknown>): void {
  if (PINTEREST_PIXEL_ID) emit("pin", () => window.pintrk?.("track", event, params));
}
export function pintrkPage(): void {
  try { if (live() && PINTEREST_PIXEL_ID) window.pintrk?.("page"); } catch { /* ignore */ }
}

/** Admin-configured pixel id (Settings) wins; the NEXT_PUBLIC_* build-time id is the fallback. Always validated. */
export const resolvePixelId = (fromSettings: string | undefined, fromEnv: string | undefined): string =>
  clean(fromSettings ?? "") || clean(fromEnv) || "";
