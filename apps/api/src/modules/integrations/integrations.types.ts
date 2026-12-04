/** Raw (unhashed) context. It lives only in memory while an event is built; builders hash PII before anything is stored or sent. */
export interface AdContext { ip?: string; userAgent?: string; fbp?: string; fbc?: string; ttclid?: string }
export interface UserInfo { email?: string | null; phone?: string | null; firstName?: string | null; lastName?: string | null; city?: string | null; state?: string | null; pincode?: string | null; externalId?: string | null }
export interface DomainItem { productId: string; name?: string; quantity: number; price: number }
export type DomainEventType = "PAGE_VIEW" | "PRODUCT_VIEW" | "ADD_TO_CART" | "CHECKOUT_STARTED" | "SEARCH" | "PURCHASE";

export interface DomainEvent {
  type: DomainEventType;
  eventId: string; // identical in the browser pixel and here, so the platforms count the event once
  occurredAt: Date;
  sourceUrl?: string;
  anonymousId?: string;
  productId?: string;
  productName?: string;
  price?: number;
  quantity?: number;
  value?: number;
  currency: string;
  items?: DomainItem[];
  searchTerm?: string;
  orderId?: string; // order number (the same transaction_id the browser sends)
  shipping?: number;
  tax?: number;
  user: UserInfo;
  ad: AdContext;
}

export type SyncOutcome = { status: "success" | "failed" | "skipped"; memberCount: number; message?: string };
export interface TestResult { success: boolean; response?: unknown; error?: string }
