"use client";

/**
 * Non-blocking analytics. Rules (see Step 4G):
 *  - fire-and-forget: the returned promise is never awaited by callers
 *  - the whole body is wrapped in try/catch that only console.warns — nothing can reach the UI
 *  - used only from effects / event handlers, never from render or Server Components
 */
const API = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");

const uuid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

function readOrCreate(storage: Storage, key: string): string {
  let id = storage.getItem(key);
  if (!id) {
    id = uuid();
    storage.setItem(key, id);
  }
  return id;
}

export const generateAnonymousId = () => readOrCreate(window.localStorage, "np_anon_id");
export const generateSessionId = () => readOrCreate(window.sessionStorage, "np_session_id");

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
      properties, // the API whitelists top-level keys, so extra data is nested here
      consentGiven: true, // TODO(Phase 2): drive from a consent banner
    });
    void fetch(`${API}/analytics/events`, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true })
      .catch((e: unknown) => console.warn("analytics failed", e));
  } catch (e) {
    console.warn("analytics failed", e);
  }
}
