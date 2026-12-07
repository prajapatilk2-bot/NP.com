import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { createCipheriv, createDecipheriv, createHash, randomUUID } from "node:crypto";
import { ProviderSettingsService } from "../../../common/providers/provider-settings.service";
import { SecurityAuditService } from "../../../common/security/security-audit.service";
import type { CheckoutMode, CreateGatewayOrderParams, CreateGatewayOrderResult, GatewayEvent, IPaymentGateway, RefundParams, RefundResult, ReturnResult, VerifyPaymentParams, VerifyPaymentResult } from "./gateway.types";
import { NOT_CONFIGURED_MESSAGE, parseForm, toPaiseFromRupees, toRupees } from "./gateway.types";

/**
 * CCAvenue's own AES-CBC scheme (node:crypto, no package): key = MD5(working key) (16 bytes → AES-128), fixed IV 00 01 … 0f, hex output.
 * (The AES-256 wording in the task is not possible with an MD5 key: MD5 is 16 bytes, and this is CCAvenue's published scheme.)
 */
const IV = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
const keyOf = (workingKey: string) => createHash("md5").update(workingKey).digest();
export function ccavEncrypt(plain: string, workingKey: string): string {
  const c = createCipheriv("aes-128-cbc", keyOf(workingKey), IV);
  return c.update(plain, "utf8", "hex") + c.final("hex");
}
export function ccavDecrypt(hex: string, workingKey: string): string {
  const d = createDecipheriv("aes-128-cbc", keyOf(workingKey), IV);
  return d.update(hex, "hex", "utf8") + d.final("utf8");
}
const parseResponse = (s: string) => Object.fromEntries(s.split("&").filter(Boolean).map((kv) => { const i = kv.indexOf("="); return [decodeURIComponent(kv.slice(0, i).replace(/\+/g, " ")), decodeURIComponent(kv.slice(i + 1).replace(/\+/g, " "))]; })) as Record<string, string>;
const METHODS: Record<string, string> = { "Credit Card": "card", "Debit Card": "card", "Net Banking": "netbanking", UPI: "upi", Wallet: "wallet" };

@Injectable()
export class CcavenueGateway implements IPaymentGateway {
  readonly id = "ccavenue" as const;
  readonly label = "CCAvenue";
  constructor(private readonly cfg: ProviderSettingsService, private readonly audit: SecurityAuditService) {}

  getCheckoutMode(): CheckoutMode { return "redirect"; }

  private async creds() {
    const v = await this.cfg.getMany(["payment.ccavenue_merchant_id", "payment.ccavenue_access_code", "payment.ccavenue_working_key", "payment.ccavenue_env"] as const);
    return { merchantId: v["payment.ccavenue_merchant_id"], accessCode: v["payment.ccavenue_access_code"], workingKey: v["payment.ccavenue_working_key"], production: v["payment.ccavenue_env"].toLowerCase() !== "test" };
  }
  async isConfigured() { const c = await this.creds(); return !!c.merchantId && !!c.accessCode && !!c.workingKey; }
  async assertConfigured() { if (!(await this.isConfigured())) throw new ServiceUnavailableException(NOT_CONFIGURED_MESSAGE); }
  async publicKey() { return undefined; }

  async createOrder(p: CreateGatewayOrderParams): Promise<CreateGatewayOrderResult> {
    await this.assertConfigured();
    const c = await this.creds();
    const b = p.billing ?? { address: "NA", city: "NA", state: "NA", zip: "000000", country: "India" };
    const params: Record<string, string> = {
      merchant_id: c.merchantId, order_id: p.orderId, amount: toRupees(p.amount), currency: p.currency,
      redirect_url: p.returnUrl ?? "", cancel_url: p.returnUrl ?? "", language: "EN",
      billing_name: p.customerName.slice(0, 60), billing_email: p.customerEmail, billing_tel: p.customerPhone.replace(/\D/g, "").slice(-10),
      billing_address: b.address.slice(0, 150), billing_city: b.city.slice(0, 30), billing_state: b.state.slice(0, 30), billing_zip: b.zip.slice(0, 15), billing_country: b.country,
      ...(p.notes?.orderId ? { merchant_param1: p.notes.orderId } : {}),
    };
    const encRequest = ccavEncrypt(Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&"), c.workingKey);
    return { gatewayOrderId: p.orderId, paymentUrl: `${c.production ? "https://secure.ccavenue.com" : "https://test.ccavenue.com"}/transaction/transaction.do?command=initiateTransaction`, checkoutData: { encRequest, access_code: c.accessCode } };
  }

  private async decode(raw: Buffer | undefined, extra?: Record<string, string>) {
    const c = await this.creds();
    const enc = extra?.encResp ?? parseForm(raw).encResp;
    if (!enc || !c.workingKey) return null;
    try { return parseResponse(ccavDecrypt(enc, c.workingKey)); } catch { return null; }
  }

  async verifyPayment(p: VerifyPaymentParams): Promise<VerifyPaymentResult> {
    await this.assertConfigured();
    const r = await this.decode(p.rawBody, p.extra);
    if (!r) return { verified: false };
    const ok = r.order_status === "Success" && (!p.gatewayOrderId || r.order_id === p.gatewayOrderId);
    return { verified: ok, amount: r.amount ? toPaiseFromRupees(r.amount) : undefined, gatewayPaymentId: r.tracking_id || undefined, method: METHODS[r.payment_mode ?? ""] };
  }

  /** CCAvenue has no public refund API: record MANUAL_REFUND_REQUIRED for the admin to process in the CCAvenue dashboard. */
  async processRefund(p: RefundParams): Promise<RefundResult> {
    const refundId = `manual_${randomUUID()}`;
    this.audit.log("MANUAL_REFUND_REQUIRED", { severity: "WARN", metadata: { gateway: "ccavenue", gatewayPaymentId: p.gatewayPaymentId, amountPaise: p.amount, reason: p.reason.slice(0, 200), refundId } });
    return { refundId, status: "manual_required" };
  }

  /** Authentic only if it decrypts with OUR working key and carries an order id. */
  async verifyWebhook(rawBody: Buffer): Promise<boolean> {
    const r = await this.decode(rawBody);
    return !!r?.order_id && !!r.order_status;
  }

  /** Decrypts with the working key (async: the key lives in Settings). Only called after verifyWebhook() passed. */
  async parseWebhook(rawBody: Buffer): Promise<GatewayEvent[]> {
    const r = await this.parseReturn({}, rawBody);
    if (!r.verified) return [];
    return [r.paid ? { kind: "paid", gatewayOrderId: r.gatewayOrderId, gatewayPaymentId: r.gatewayPaymentId, amount: r.amount, method: r.method } : { kind: "failed", gatewayOrderId: r.gatewayOrderId, reason: r.reason }];
  }

  async parseReturn(params: Record<string, string>, rawBody?: Buffer): Promise<ReturnResult> {
    const r = await this.decode(rawBody, params);
    if (!r?.order_id) return { verified: false, paid: false, reason: "Could not decrypt the response" };
    const paid = r.order_status === "Success";
    return { verified: true, paid, gatewayOrderId: r.order_id, gatewayPaymentId: r.tracking_id || undefined, amount: r.amount ? toPaiseFromRupees(r.amount) : undefined, method: METHODS[r.payment_mode ?? ""], reason: paid ? undefined : r.failure_message || r.status_message || r.order_status };
  }
}
