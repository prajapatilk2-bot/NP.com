import type { PaymentGatewayId } from "../../../common/providers/provider-keys";

export type CheckoutMode = "sdk" | "redirect";

export interface CreateGatewayOrderParams {
  amount: number;            // paise (₹1 = 100)
  currency: string;          // "INR"
  orderId: string;           // merchant reference for THIS payment attempt (unique per attempt for redirect gateways)
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  notes?: Record<string, string>;
  returnUrl?: string;        // where the gateway sends the browser back (API /payments/return)
  billing?: { address: string; city: string; state: string; zip: string; country: string };
}
export interface CreateGatewayOrderResult {
  gatewayOrderId: string;                  // gateway's own order id (the id we stored/look up by)
  paymentUrl?: string;                     // redirect gateways
  checkoutData?: Record<string, unknown>;  // SDK params / form fields
}
export interface VerifyPaymentParams {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  signature: string;
  rawBody?: Buffer;                        // webhook / return body
  extra?: Record<string, string>;          // e.g. Cashfree timestamp + order amount for the signature check
}
export interface VerifyPaymentResult { verified: boolean; amount?: number /* paise */; gatewayPaymentId?: string; method?: string }
export interface RefundParams { gatewayPaymentId: string; amount: number /* paise */; reason: string; gatewayOrderId?: string; refundRef?: string; notes?: Record<string, string> }
export interface RefundResult { refundId: string; status: "processed" | "pending" | "manual_required" | string }

export interface GatewayEvent {
  kind: "paid" | "failed" | "refund";
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  method?: string;
  amount?: number;           // paise
  reason?: string;
  refundId?: string;
  refundProcessed?: boolean;
}
export interface ReturnResult { verified: boolean; paid: boolean; gatewayOrderId?: string; gatewayPaymentId?: string; amount?: number; method?: string; reason?: string }

export interface IPaymentGateway {
  readonly id: PaymentGatewayId;
  readonly label: string;
  getCheckoutMode(): CheckoutMode;
  isConfigured(): Promise<boolean>;
  /** Throws 503 "Payment not configured — contact support" when credentials are missing. */
  assertConfigured(): Promise<void>;
  /** Razorpay key_id / Cashfree app id. Never a secret. */
  publicKey(): Promise<string | undefined>;
  createOrder(p: CreateGatewayOrderParams): Promise<CreateGatewayOrderResult>;
  verifyPayment(p: VerifyPaymentParams): Promise<VerifyPaymentResult>;
  processRefund(p: RefundParams): Promise<RefundResult>;
  /** Authenticates a server-to-server notification (async: credentials live in Settings). */
  verifyWebhook(rawBody: Buffer, signature: string, headers?: Record<string, string | undefined>): boolean | Promise<boolean>;
  /** Called only AFTER verifyWebhook() passed. */
  parseWebhook(rawBody: Buffer): GatewayEvent[] | Promise<GatewayEvent[]>;
  /** Browser return (redirect / Cashfree return_url): verify + normalise. */
  parseReturn(params: Record<string, string>, rawBody?: Buffer): Promise<ReturnResult>;
}

export const NOT_CONFIGURED_MESSAGE = "Payment not configured — contact support";
export const toRupees = (paise: number) => (Math.round(paise) / 100).toFixed(2);
export const toPaiseFromRupees = (r: string | number) => Math.round(Number(r) * 100);
/** application/x-www-form-urlencoded body → flat object (first value wins). */
export function parseForm(raw: Buffer | string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(typeof raw === "string" ? raw : raw?.toString("utf8") ?? "")) if (!(k in out)) out[k] = v;
  return out;
}
