"use client";

/**
 * Non-blocking analytics. Rules (see Step 4G):
 *  - fire-and-forget: the returned promise is never awaited by callers
 *  - the whole body is wrapped in try/catch that only console.warns — nothing can reach the UI
 *  - used only from effects / event handlers, never from render or Server Components
 */
const API = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");

import { adCookiesHeader } from "./ad-cookies";
import { generateAnonymousId, generateSessionId, hasAnalyticsConsent } from "./anon-id";

export { generateAnonymousId, generateSessionId };

export type TrackedEventType =
  | "PAGE_VIEW" | "PRODUCT_VIEW" | "PRODUCT_IMAGE_CLICK" | "SEARCH" | "FILTER_APPLIED" | "SCROLL_DEPTH"
  | "ADD_TO_CART" | "REMOVE_FROM_CART" | "WISHLIST_ADD" | "WISHLIST_REMOVE"
  | "CHECKOUT_STARTED" | "CHECKOUT_STEP" | "PURCHASE" | "CAMPAIGN_CLICK" | "CAMPAIGN_IMPRESSION";

export interface TrackProps {
  productId?: string;
  orderId?: string;
  [key: string]: unknown;
}

/**
 * Returns the event id (`<TYPE>_<orderId|sessionId>_<unix seconds>[_<productId>]`, or props.eventId when given). The same id is sent to
 * the API and must be passed to the browser pixels, so Meta / TikTok count the browser + server copies once.
 */
export function track(eventType: TrackedEventType, props: TrackProps & { eventId?: string } = {}): string | undefined {
  try {
    if (typeof window === "undefined") return undefined;
    const { productId, orderId, eventId: given, ...properties } = props;
    const sessionId = generateSessionId();
    const eventId = given ?? `${eventType}_${orderId ?? sessionId}_${Math.floor(Date.now() / 1000)}${productId ? `_${productId}` : ""}`;
    const body = JSON.stringify({
      // Before analytics consent nothing is persisted: the per-tab session id stands in, so no cross-visit identifier exists.
      anonymousId: hasAnalyticsConsent() ? generateAnonymousId() : sessionId,
      sessionId,
      eventType,
      eventId,
      pageUrl: window.location.pathname + window.location.search,
      ...(productId ? { productId } : {}),
      ...(orderId ? { orderId } : {}),
      // the API whitelists top-level keys, so extra data is nested here; referrer feeds traffic-source reports
      properties: eventType === "PAGE_VIEW" && document.referrer && !document.referrer.startsWith(window.location.origin) ? { ...properties, referrer: document.referrer } : properties,
      consentGiven: hasAnalyticsConsent(),
    });
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    const ad = adCookiesHeader(); // only with ad consent: lets the API forward this event server-side to Meta / TikTok / GA4
    if (ad) headers["X-Ad-Cookies"] = ad;
    void fetch(`${API}/analytics/events`, { method: "POST", headers, body, keepalive: true })
      .catch((e: unknown) => console.warn("analytics failed", e));
    return eventId;
  } catch (e) {
    console.warn("analytics failed", e);
    return undefined;
  }
}

// ── Campaign attribution ────────────────────────────────────────────────────

const CLICK_KEY = "np_last_campaign_click";
const ATTRIBUTION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface CampaignClick { campaignId: string; creativeId: string; platform: string; clickedAt: string }

/** Records an ad click (event + sessionStorage so the purchase can carry it). Fire-and-forget, never throws. */
export function trackCampaignClick(campaignId: string, creativeId: string, platform: string): void {
  try {
    if (typeof window === "undefined" || !campaignId) return;
    const click: CampaignClick = { campaignId, creativeId, platform, clickedAt: new Date().toISOString() };
    try { window.sessionStorage.setItem(CLICK_KEY, JSON.stringify(click)); } catch { /* storage blocked: the event below still records the click */ }
    track("CAMPAIGN_CLICK", { campaignId, creativeId, platform });
  } catch (e) {
    console.warn("campaign click tracking failed", e);
  }
}

/** Records that an ad was shown. Fire-and-forget, never throws. */
export function trackCampaignImpression(campaignId: string, creativeId: string, platform: string): void {
  try {
    if (typeof window === "undefined" || !campaignId) return;
    track("CAMPAIGN_IMPRESSION", { campaignId, creativeId, platform });
  } catch (e) {
    console.warn("campaign impression tracking failed", e);
  }
}

/** Returns the stored click if it is younger than 7 days, and always clears it. */
export function takeLastCampaignClick(): CampaignClick | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.sessionStorage.getItem(CLICK_KEY);
    window.sessionStorage.removeItem(CLICK_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<CampaignClick>;
    const age = Date.now() - new Date(c.clickedAt ?? 0).getTime();
    return c.campaignId && c.clickedAt && age >= 0 && age <= ATTRIBUTION_WINDOW_MS ? (c as CampaignClick) : null;
  } catch {
    return null;
  }
}
