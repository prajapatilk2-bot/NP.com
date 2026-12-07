import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { ProviderSettingsService } from "../../../common/providers/provider-settings.service";
import { ProviderHttpError, httpRequest } from "../../../common/providers/outbound";
import { safeEqualHex } from "../../../common/utils/crypto.util";
import type { CheckoutMode, CreateGatewayOrderParams, CreateGatewayOrderResult, GatewayEvent, IPaymentGateway, RefundParams, RefundResult, ReturnResult, VerifyPaymentParams, VerifyPaymentResult } from "./gateway.types";
import { NOT_CONFIGURED_MESSAGE, parseForm, toPaiseFromRupees, toRupees } from "./gateway.types";

const sha512 = (s: string) => createHash("sha512").update(s).digest("hex");
const METHODS: Record<string, string> = { CC: "card", DC: "card", NB: "netbanking", UPI: "upi", CASH: "wallet", EMI: "card" };

/** PayU (redirect). No SDK: signed form POST to PayU, hash-verified postback, refunds via the merchant postservice API. */
@Injectable()
export class PayuGateway implements IPaymentGateway {
  readonly id = "payu" as const;
  readonly label = "PayU";
  private readonly logger = new Logger("PayuGateway");
  constructor(private readonly cfg: ProviderSettingsService) {}

  getCheckoutMode(): CheckoutMode { return "redirect"; }

  private async creds() {
    const v = await this.cfg.getMany(["payment.payu_merchant_key", "payment.payu_merchant_salt", "payment.payu_env"] as const);
    return { key: v["payment.payu_merchant_key"], salt: v["payment.payu_merchant_salt"], production: v["payment.payu_env"].toLowerCase() === "production" };
  }
  async isConfigured() { const c = await this.creds(); return !!c.key && !!c.salt; }
  async assertConfigured() { if (!(await this.isConfigured())) throw new ServiceUnavailableException(NOT_CONFIGURED_MESSAGE); }
  async publicKey() { return undefined; }

  async createOrder(p: CreateGatewayOrderParams): Promise<CreateGatewayOrderResult> {
    await this.assertConfigured();
    const c = await this.creds();
    const amount = toRupees(p.amount);
    const productinfo = "NutroPact Order";
    const firstname = p.customerName.replace(/[^A-Za-z0-9 ]/g, "").trim().slice(0, 60) || "Customer";
    // hash = SHA512(key|txnid|amount|productinfo|firstname|email|udf1..udf10 (all empty → 11 pipes)|salt)
    const hash = sha512(`${c.key}|${p.orderId}|${amount}|${productinfo}|${firstname}|${p.customerEmail}|||||||||||${c.salt}`);
    const url = p.returnUrl ?? "";
    const fields = { key: c.key, txnid: p.orderId, amount, productinfo, firstname, email: p.customerEmail, phone: p.customerPhone.replace(/\D/g, "").slice(-10), surl: url, furl: url, hash };
    return { gatewayOrderId: p.orderId, paymentUrl: `${c.production ? "https://secure.payu.in" : "https://test.payu.in"}/_payment`, checkoutData: fields };
  }

  /** Reverse hash: SHA512([additionalCharges|]salt|status||||||udf5..udf1|email|firstname|productinfo|amount|txnid|key). */
  private async checkPostback(f: Record<string, string>) {
    const c = await this.creds();
    const seq = `${c.salt}|${f.status ?? ""}|||||||||||${f.email ?? ""}|${f.firstname ?? ""}|${f.productinfo ?? ""}|${f.amount ?? ""}|${f.txnid ?? ""}|${c.key}`;
    const expected = sha512(f.additionalCharges ? `${f.additionalCharges}|${seq}` : seq);
    return { hashOk: !!f.hash && safeEqualHex(expected, f.hash.toLowerCase()), keyOk: f.key === c.key };
  }

  async verifyPayment(p: VerifyPaymentParams): Promise<VerifyPaymentResult> {
    await this.assertConfigured();
    const f = { ...parseForm(p.rawBody), ...(p.extra ?? {}) };
    if (p.signature && !f.hash) f.hash = p.signature;
    const { hashOk, keyOk } = await this.checkPostback(f);
    const verified = hashOk && keyOk && f.status === "success" && (!p.gatewayOrderId || f.txnid === p.gatewayOrderId);
    return { verified, amount: f.amount ? toPaiseFromRupees(f.amount) : undefined, gatewayPaymentId: f.mihpayid || p.gatewayPaymentId || undefined, method: METHODS[(f.mode ?? "").toUpperCase()] };
  }

  async processRefund(p: RefundParams): Promise<RefundResult> {
    await this.assertConfigured();
    const c = await this.creds();
    const command = "cancel_refund_transaction";
    const token = (p.refundRef ?? `rf${Date.now().toString(36)}`).replace(/[^A-Za-z0-9]/g, "").slice(0, 40);
    try {
      const r = await httpRequest(`${c.production ? "https://info.payu.in/merchant/postservice.php" : "https://test.payu.in/merchant/postservice"}?form=2`, {
        form: { key: c.key, command, var1: p.gatewayPaymentId, var2: token, var3: toRupees(p.amount), hash: sha512(`${c.key}|${command}|${p.gatewayPaymentId}|${c.salt}`) },
      });
      const j = r.json as { status?: number | string; msg?: string; request_id?: string } | null;
      if (!j || Number(j.status) !== 1) throw new BadGatewayException(`PayU refund rejected${j?.msg ? `: ${String(j.msg).slice(0, 120)}` : ""}`);
      return { refundId: String(j.request_id ?? token), status: "pending" }; // PayU settles refunds asynchronously
    } catch (e) {
      if (e instanceof BadGatewayException) throw e;
      this.logger.error(`PayU refund failed: ${(e as Error).message}`);
      throw new BadGatewayException(e instanceof ProviderHttpError ? "Payment provider error" : "Payment provider error while creating the refund");
    }
  }

  /** PayU's server-to-server notification carries the same signed fields as the browser postback (no header). */
  async verifyWebhook(rawBody: Buffer): Promise<boolean> {
    if (!rawBody?.length) return false;
    const { hashOk, keyOk } = await this.checkPostback(parseForm(rawBody));
    return hashOk && keyOk;
  }

  parseWebhook(rawBody: Buffer): GatewayEvent[] {
    const f = parseForm(rawBody);
    const common = { gatewayOrderId: f.txnid, gatewayPaymentId: f.mihpayid || undefined, method: METHODS[(f.mode ?? "").toUpperCase()], amount: f.amount ? toPaiseFromRupees(f.amount) : undefined };
    if (f.status === "success") return [{ kind: "paid", ...common }];
    if (f.status === "failure" || f.status === "failed") return [{ kind: "failed", ...common, reason: f.error_Message || f.field9 || "Payment failed" }];
    return [];
  }

  async parseReturn(params: Record<string, string>, rawBody?: Buffer): Promise<ReturnResult> {
    const f = Object.keys(params).length ? params : parseForm(rawBody);
    const { hashOk, keyOk } = await this.checkPostback(f);
    if (!hashOk || !keyOk) return { verified: false, paid: false, gatewayOrderId: f.txnid, reason: "Invalid hash" };
    return { verified: true, paid: f.status === "success", gatewayOrderId: f.txnid, gatewayPaymentId: f.mihpayid || undefined, amount: f.amount ? toPaiseFromRupees(f.amount) : undefined, method: METHODS[(f.mode ?? "").toUpperCase()], reason: f.status === "success" ? undefined : f.error_Message || "Payment failed" };
  }
}
