import { BadRequestException, ConflictException, Injectable, Logger } from "@nestjs/common";
import { CacheService } from "../../common/cache/cache.service";
import type { PaymentGatewayId } from "../../common/providers/provider-keys";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { PaymentGatewayRegistry } from "./gateways/gateway.registry";
import { RazorpayService } from "./razorpay.service";

const TTL = 3600;
/** What we remember about an open token order. The order itself does NOT exist yet — it is created only after the token is verified. */
export interface TokenBinding { cartId: string; tokenAmount: number; owner: string; gateway: PaymentGatewayId; pendingRef: string }
/** A server-verified token payment (written by the verify endpoint, the browser return, or the webhook — never by the client). */
export interface TokenPaid { gatewayPaymentId: string; amount?: number /* paise */; method?: string }
export interface TokenContact { name?: string; email?: string; phone?: string }

/** Neutral placeholders when a guest hasn't given contact details yet (gateways insist on a syntactically valid email / 10-digit phone). */
const FALLBACK = { name: "Customer", email: "customer@example.com", phone: "9999999999" };
const bindingKey = (id: string) => `token-order:${id}`;
const paidKey = (id: string) => `token-paid:${id}`;
/** Gateway order ids are `<pendingRef>_token`; that suffix is how token payments are recognised next to normal order payments. */
export const TOKEN_SUFFIX = "_token";

/**
 * Partial-COD token (advance) payment through the ACTIVE payment gateway. The flow is unchanged: the customer pays the token first,
 * then the order is created with proof of that payment. This service owns the gateway side of it (create, verify, webhook/return).
 */
@Injectable()
export class TokenPaymentService {
  private readonly logger = new Logger(TokenPaymentService.name);
  constructor(private readonly gateways: PaymentGatewayRegistry, private readonly cache: CacheService, private readonly razorpay: RazorpayService, private readonly audit: SecurityAuditService) {}

  /** `<pendingRef>_token`, ≤ 22 chars and unique per attempt (PayU limits txnid to 25 and rejects a reused txnid). */
  private attemptRef(pendingRef: string) {
    return `${pendingRef.replace(/[^A-Za-z0-9]/g, "").slice(0, 10)}${Date.now().toString(36).slice(-6)}${TOKEN_SUFFIX}`;
  }

  async create(p: { pendingRef: string; tokenAmount: number; totalAmount: number; cartId: string; owner: string; contact: TokenContact; apiBase?: string }) {
    const candidates = await this.gateways.candidates(); // active, then fallback (configured ones only)
    await candidates[0]!.assertConfigured(); // 503 "Payment not configured — contact support"
    const amount = Math.round(p.tokenAmount * 100);
    const remaining = Math.round((p.totalAmount - p.tokenAmount) * 100) / 100;
    let gateway = candidates[0]!;
    let created: Awaited<ReturnType<typeof gateway.createOrder>> | undefined;
    for (const [i, g] of candidates.entries()) {
      gateway = g;
      try {
        created = await g.createOrder({
          amount, currency: "INR", orderId: this.attemptRef(p.pendingRef),
          customerName: p.contact.name?.trim() || FALLBACK.name, customerEmail: p.contact.email?.trim() || FALLBACK.email, customerPhone: p.contact.phone?.replace(/\D/g, "").slice(-10) || FALLBACK.phone,
          notes: { type: "partial_cod_token", totalAmount: String(p.totalAmount), codAmount: String(remaining), pendingRef: p.pendingRef.slice(0, 64), cartId: p.cartId },
          returnUrl: p.apiBase ? `${p.apiBase}/api/v1/payments/return?gateway=${g.id}` : undefined,
        });
        break;
      } catch (e) {
        if (i === candidates.length - 1) throw e;
        this.logger.warn(`Gateway ${g.id} could not create the partial-COD advance (${(e as Error).message}); trying the fallback gateway`);
      }
    }
    if (!created) throw new Error("No payment gateway available");
    const gatewayOrderId = created.gatewayOrderId;
    await this.cache.setJson(bindingKey(gatewayOrderId), { cartId: p.cartId, tokenAmount: p.tokenAmount, owner: p.owner, gateway: gateway.id, pendingRef: p.pendingRef }, TTL);
    const publicKey = await gateway.publicKey();
    const base = { gateway: gateway.id, mode: gateway.getCheckoutMode(), gatewayOrderId, paymentUrl: created.paymentUrl, checkoutData: created.checkoutData, publicKey, amount, tokenAmount: p.tokenAmount, currency: "INR", remainingAmount: remaining };
    // Legacy Razorpay field names are kept so older clients keep working.
    return gateway.id === "razorpay" ? { ...base, razorpayOrderId: gatewayOrderId, keyId: publicKey } : base;
  }

  /** Bindings written before multi-gateway support carry no `gateway` → they were Razorpay. */
  async binding(tokenOrderId: string): Promise<TokenBinding | null> {
    const b = await this.cache.getJson<Omit<TokenBinding, "gateway"> & { gateway?: PaymentGatewayId }>(bindingKey(tokenOrderId));
    return b ? { ...b, gateway: b.gateway ?? "razorpay", pendingRef: b.pendingRef ?? "" } : null;
  }
  isTokenRef(gatewayOrderId?: string) { return !!gatewayOrderId && gatewayOrderId.endsWith(TOKEN_SUFFIX); }

  /** Records a server-verified payment (webhook / return / verify). Returns false when this id is not one of ours (→ not a token order). */
  async recordPaid(tokenOrderId: string, paid: TokenPaid): Promise<boolean> {
    const b = await this.binding(tokenOrderId);
    if (!b) return false;
    if (paid.amount !== undefined && Math.abs(paid.amount - Math.round(b.tokenAmount * 100)) > 1) {
      this.audit.log("PAYMENT_AMOUNT_MISMATCH", { severity: "WARN", metadata: { gateway: b.gateway, kind: "partial_cod_token", expectedPaise: Math.round(b.tokenAmount * 100), gotPaise: paid.amount } });
      return true; // ours, but not accepted
    }
    await this.cache.setJson(paidKey(tokenOrderId), paid, TTL * 24);
    return true;
  }

  /**
   * Is this token paid? Looks for a server-side record first; Cashfree (SDK mode) is then asked directly. Redirect gateways (PayU,
   * CCAvenue) can only be confirmed by their signed return/webhook, which writes the record.
   */
  async status(tokenOrderId: string, hint?: { paymentId?: string; signature?: string }): Promise<{ paid: boolean; tokenAmount: number; gateway: PaymentGatewayId } | null> {
    const b = await this.binding(tokenOrderId);
    if (!b) return null;
    let paid = await this.cache.getJson<TokenPaid>(paidKey(tokenOrderId));
    if (!paid) {
      const gateway = this.gateways.get(b.gateway);
      try {
        if (b.gateway === "razorpay") {
          if (hint?.paymentId && hint.signature && (await this.razorpay.verifyCheckoutSignature(tokenOrderId, hint.paymentId, hint.signature))) paid = { gatewayPaymentId: hint.paymentId };
          else if (hint?.paymentId || hint?.signature) throw new BadRequestException({ message: "Payment signature verification failed", code: "INVALID_SIGNATURE" });
        } else if (gateway.getCheckoutMode() === "sdk") {
          const r = await gateway.verifyPayment({ gatewayOrderId: tokenOrderId, gatewayPaymentId: hint?.paymentId ?? "", signature: "" });
          if (r.verified) paid = { gatewayPaymentId: r.gatewayPaymentId ?? hint?.paymentId ?? `${b.gateway}_${tokenOrderId}`, amount: r.amount, method: r.method };
        }
      } catch (e) {
        if (e instanceof BadRequestException) throw e;
        this.logger.warn(`token verification via ${b.gateway} failed: ${(e as Error).message}`);
      }
      if (paid && !(await this.recordPaid(tokenOrderId, paid))) paid = null;
      if (paid) paid = await this.cache.getJson<TokenPaid>(paidKey(tokenOrderId)); // null when the amount was rejected
    }
    return { paid: !!paid, tokenAmount: b.tokenAmount, gateway: b.gateway };
  }

  /** Used by OrdersService when the order is submitted: returns the verified payment or throws. */
  async confirm(tokenOrderId: string, hint?: { paymentId?: string; signature?: string }): Promise<{ binding: TokenBinding; paid: TokenPaid }> {
    const binding = await this.binding(tokenOrderId);
    if (!binding) throw new BadRequestException({ message: "Token payment does not belong to this cart", code: "TOKEN_NOT_BOUND" });
    if (binding.gateway === "razorpay" && (!hint?.paymentId || !hint.signature)) throw new BadRequestException("PARTIAL_COD requires tokenAmount, tokenPaymentId, tokenOrderId and tokenSignature");
    const s = await this.status(tokenOrderId, hint);
    const paid = s?.paid ? await this.cache.getJson<TokenPaid>(paidKey(tokenOrderId)) : null;
    if (!paid) throw new ConflictException({ message: "Your token payment has not been confirmed yet. If money was deducted, wait a minute and try again, or contact support.", code: "TOKEN_NOT_PAID" });
    return { binding, paid };
  }
}
