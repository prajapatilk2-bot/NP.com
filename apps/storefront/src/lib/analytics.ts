"use client";

/**
 * Non-blocking analytics. Rules (see Step 4G):
 *  - fire-and-forget: the returned promise is never awaited by callers
 *  - the whole body is wrapped in try/catch that only console.warns — nothing can reach the UI
 *  - used only from effects / event handlers, never from render or Server Components
 */
const API = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");

import { generateAnonymousId, generateSessionId, hasAnalyticsConsent } from "./anon-id";

export { generateAnonymousId, generateSessionId };

export type TrackedEventType =
  | "PAGE_VIEW" | "PRODUCT_VIEW" | "PRODUCT_IMAGE_CLICK" | "SEARCH" | "FILTER_APPLIED" | "SCROLL_DEPTH"
  | "ADD_TO_CART" | "REMOVE_FROM_CART" | "WISHLIST_ADD" | "WISHLIST_REMOVE"
  | "CHECKOUT_STARTED" | "CHECKOUT_STEP" | "PURCHASE" | "CAMPAIGN_CLICK";

export interface TrackProps {
  productId?: string;
  orderId?: string;
  [key: string]: unknown;
}

export function track(eventType: TrackedEventType, props: TrackProps = {}): void {
  try {
    if (typeof window === "undefined") return;
    const { productId, orderId, ...properties } = props;
    const body = JSON.stringify({
      anonymousId: generateAnonymousId(),
      sessionId: generateSessionId(),
      eventType,
      pageUrl: window.location.pathname + window.location.search,
      ...(productId ? { productId } : {}),
      ...(orderId ? { orderId } : {}),
      // the API whitelists top-level keys, so extra data is nested here; referrer feeds traffic-source reports
      properties: eventType === "PAGE_VIEW" && document.referrer && !document.referrer.startsWith(window.location.origin) ? { ...properties, referrer: document.referrer } : properties,
      consentGiven: hasAnalyticsConsent(),
    });
    void fetch(`${API}/analytics/events`, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true })
      .catch((e: unknown) => console.warn("analytics failed", e));
  } catch (e) {
    console.warn("analytics failed", e);
  }
}
