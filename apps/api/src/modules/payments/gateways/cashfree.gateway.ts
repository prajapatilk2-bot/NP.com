import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { ProviderSettingsService } from "../../../common/providers/provider-settings.service";
import { ProviderHttpError, httpRequest } from "../../../common/providers/outbound";
import type { CheckoutMode, CreateGatewayOrderParams, CreateGatewayOrderResult, GatewayEvent, IPaymentGateway, RefundParams, RefundResult, ReturnResult, VerifyPaymentParams, VerifyPaymentResult } from "./gateway.types";
import { NOT_CONFIGURED_MESSAGE, toPaiseFromRupees } from "./gateway.types";

const SANDBOX = "https://sandbox.cashfree.com/pg";
const PROD = "https://api.cashfree.com/pg";
const last10 = (p: string) => p.replace(/\D/g, "").slice(-10);

function sameSig(expected: Buffer, given: string): boolean {
  for (const enc of ["base64", "hex"] as const) {
    const g = Buffer.from(given, enc);
    if (g.length === expected.length && g.length > 0 && timingSafeEqual(g, expected)) return true;
  }
  return false;
}

/** Cashfree PG (API version 2023-08-01) over direct HTTPS. Checkout: JS SDK with the returned payment_session_id. */
@Injectable()
export class CashfreeGateway implements IPaymentGateway {
  readonly id = "cashfree" as const;
  readonly label = "Cashfree";
  private readonly logger = new Logger("CashfreeGateway");
  constructor(private readonly cfg: ProviderSettingsService) {}

  getCheckoutMode(): CheckoutMode { return "sdk"; }

  private async creds() {
    const v = await this.cfg.getMany(["payment.cashfree_app_id", "payment.cashfree_secret_key", "payment.cashfree_webhook_secret", "payment.cashfree_env"] as const);
    return { appId: v["payment.cashfree_app_id"], secret: v["payment.cashfree_secret_key"], webhookSecret: v["payment.cashfree_webhook_secret"] || v["payment.cashfree_secret_key"], production: v["payment.cashfree_env"].toLowerCase() === "production" };
  }
  async isConfigured() { const c = await this.creds(); return !!c.appId && !!c.secret; }
  async assertConfigured() { if (!(await this.isConfigured())) throw new ServiceUnavailableException(NOT_CONFIGURED_MESSAGE); }
  async publicKey() { return (await this.creds()).appId || undefined; }

  private async call<T>(method: "GET" | "POST", path: string, json?: unknown): Promise<T> {
    const c = await this.creds();
    try {
      const r = await httpRequest(`${c.production ? PROD : SANDBOX}${path}`, { method, json, headers: { "x-api-version": "2023-08-01", "x-client-id": c.appId, "x-client-secret": c.secret } });
      return r.json as T;
    } catch (e) {
      this.logger.error(`Cashfree ${method} ${path.replace(/\/[^/]*$/, "/…")} failed: ${(e as Error).message}`);
      if (e instanceof ProviderHttpError) throw new BadGatewayException("Payment provider error");
      throw e;
    }
  }

  async createOrder(p: CreateGatewayOrderParams): Promise<CreateGatewayOrderResult> {
    await this.assertConfigured();
    const c = await this.creds();
    const o = await this.call<{ order_id: string; cf_order_id?: string | number; payment_session_id: string }>("POST", "/orders", {
      order_id: p.orderId, order_amount: Number((p.amount / 100).toFixed(2)), order_currency: p.currency,
      customer_details: { customer_id: createHash("sha256").update(p.customerEmail || p.customerPhone).digest("hex").slice(0, 24), customer_name: p.customerName, customer_email: p.customerEmail, customer_phone: last10(p.customerPhone) },
      ...(p.returnUrl ? { order_meta: { return_url: `${p.returnUrl}${p.returnUrl.includes("?") ? "&" : "?"}order_id={order_id}` } } : {}),
      order_note: (p.notes?.orderNumber ?? "").slice(0, 100) || undefined,
    });
    return { gatewayOrderId: o.order_id ?? p.orderId, checkoutData: { paymentSessionId: o.payment_session_id, cfOrderId: o.cf_order_id, appId: c.appId, mode: c.production ? "production" : "sandbox" } };
  }

  /** Authoritative check: GET the order and require order_status === "PAID". The optional HMAC (orderId+amount+timestamp) is verified when supplied. */
  async verifyPayment(p: VerifyPaymentParams): Promise<VerifyPaymentResult> {
    await this.assertConfigured();
    const c = await this.creds();
    if (p.signature && p.extra?.timestamp && p.extra.orderAmount) {
      const expected = createHmac("sha256", c.secret).update(`${p.gatewayOrderId}${p.extra.orderAmount}${p.extra.timestamp}`).digest();
      if (!sameSig(expected, p.signature)) return { verified: false };
    }
    const order = await this.call<{ order_status?: string; order_amount?: number | string }>("GET", `/orders/${encodeURIComponent(p.gatewayOrderId)}`);
    if (order.order_status !== "PAID") return { verified: false };
    let paymentId = p.gatewayPaymentId, method: string | undefined;
    try {
      const pays = await this.call<{ payment_status?: string; cf_payment_id?: string | number; payment_group?: string }[]>("GET", `/orders/${encodeURIComponent(p.gatewayOrderId)}/payments`);
      const ok = Array.isArray(pays) ? pays.find((x) => x.payment_status === "SUCCESS") : undefined;
      if (ok?.cf_payment_id) paymentId = String(ok.cf_payment_id);
      method = ok?.payment_group;
    } catch { /* order is PAID; the payment id falls back below */ }
    return { verified: true, amount: toPaiseFromRupees(order.order_amount ?? 0), gatewayPaymentId: paymentId || `cf_${p.gatewayOrderId}`, method };
  }

  async processRefund(p: RefundParams): Promise<RefundResult> {
    await this.assertConfigured();
    if (!p.gatewayOrderId) throw new BadGatewayException("Cashfree refunds need the gateway order id");
    const refundId = (p.refundRef ?? `rf_${Date.now().toString(36)}`).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
    const r = await this.call<{ refund_id?: string; refund_status?: string }>("POST", `/orders/${encodeURIComponent(p.gatewayOrderId)}/refunds`, { refund_amount: Number((p.amount / 100).toFixed(2)), refund_id: refundId, refund_note: p.reason.slice(0, 100) });
    return { refundId: r.refund_id ?? refundId, status: r.refund_status === "SUCCESS" ? "processed" : "pending" };
  }

  /** x-webhook-signature = base64(HMAC-SHA256(secret, rawBody)); Cashfree's production form signs `timestamp + rawBody` (x-webhook-timestamp) — both accepted. */
  async verifyWebhook(rawBody: Buffer, signature: string, headers: Record<string, string | undefined> = {}): Promise<boolean> {
    if (!signature || !rawBody?.length) return false;
    const c = await this.creds();
    if (!c.webhookSecret) return false;
    const ts = headers["x-webhook-timestamp"];
    const candidates = [createHmac("sha256", c.webhookSecret).update(rawBody).digest(), ...(ts ? [createHmac("sha256", c.webhookSecret).update(Buffer.concat([Buffer.from(ts), rawBody])).digest()] : [])];
    return candidates.some((e) => sameSig(e, signature));
  }

  parseWebhook(rawBody: Buffer): GatewayEvent[] {
    type D = { type?: string; data?: { order?: { order_id?: string; order_amount?: number }; payment?: { cf_payment_id?: string | number; payment_group?: string; payment_amount?: number; payment_message?: string }; refund?: { refund_id?: string; refund_status?: string; order_id?: string } } };
    const d = JSON.parse(rawBody.toString("utf8")) as D;
    const orderId = d.data?.order?.order_id;
    switch (d.type) {
      case "PAYMENT_SUCCESS_WEBHOOK": return [{ kind: "paid", gatewayOrderId: orderId, gatewayPaymentId: d.data?.payment?.cf_payment_id !== undefined ? String(d.data.payment.cf_payment_id) : undefined, method: d.data?.payment?.payment_group, amount: d.data?.payment?.payment_amount !== undefined ? toPaiseFromRupees(d.data.payment.payment_amount) : undefined }];
      case "PAYMENT_FAILED_WEBHOOK": case "PAYMENT_USER_DROPPED_WEBHOOK": return [{ kind: "failed", gatewayOrderId: orderId, reason: d.data?.payment?.payment_message }];
      case "REFUND_STATUS_WEBHOOK": return [{ kind: "refund", refundId: d.data?.refund?.refund_id, refundProcessed: d.data?.refund?.refund_status === "SUCCESS" }];
      default: return [];
    }
  }

  async parseReturn(params: Record<string, string>): Promise<ReturnResult> {
    const orderId = params.order_id;
    if (!orderId) return { verified: false, paid: false, reason: "Missing order_id" };
    const r = await this.verifyPayment({ gatewayOrderId: orderId, gatewayPaymentId: "", signature: "" });
    return { verified: true, paid: r.verified, gatewayOrderId: orderId, gatewayPaymentId: r.gatewayPaymentId, amount: r.amount, method: r.method, reason: r.verified ? undefined : "Payment not completed" };
  }
}
