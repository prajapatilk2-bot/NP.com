import { safeReviver } from "../../common/security/request-middleware";
import { InjectQueue } from "@nestjs/bull";
import type { Queue } from "bull";
import { Q_AUTOMATION } from "../shipping/shipping.constants";
import { RecommendationsService } from "../recommendations/recommendations.service";
import { TriggerService } from "../automation/trigger.service";
import { AttributionService } from "../advertising/attribution/attribution.service";
import { IntegrationsService } from "../integrations/integrations.service";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { OrderStatus, PaymentMethodType, PaymentStatus, PaymentTransactionStatus, Prisma, PrismaClient, RefundStatus } from "@nutropact/database";
import type { AuthUser } from "../../common/types/auth-user";
import { toJson } from "../../common/utils/json.util";
import { InventoryService } from "../inventory/inventory.service";
import type { CreatePaymentOrderDto, RefundDto, VerifyPaymentDto } from "./dto/payment.dto";
import { RazorpayService } from "./razorpay.service";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { PAYMENT_GATEWAYS, type PaymentGatewayId } from "../../common/providers/provider-keys";
import { PaymentGatewayRegistry } from "./gateways/gateway.registry";
import { TokenPaymentService } from "./token-payment.service";
import type { GatewayEvent, VerifyPaymentResult } from "./gateways/gateway.types";
import { WalletLedgerService } from "../wallet/wallet-ledger.service";
import { WalletTopupSettlementService } from "../wallet/wallet-topup-settlement.service";
import { walletAudience } from "../wallet/wallet-audience";
import { loadWalletSettings } from "../wallet/wallet.config";

const toPaise = (d: Prisma.Decimal | number) => new Prisma.Decimal(d).mul(100).toDecimalPlaces(0).toNumber();

const METHODS: Record<string, PaymentMethodType> = { upi: "UPI", card: "CARD", netbanking: "NETBANKING", wallet: "WALLET", cod: "COD" };
const mapMethod = (m?: string): PaymentMethodType | undefined => (m ? METHODS[m.toLowerCase()] ?? "OTHER" : undefined);

interface RzpPaymentEntity { id: string; order_id?: string; amount?: number; method?: string; error_description?: string; error_code?: string }
interface RzpRefundEntity { id: string; payment_id?: string; amount?: number; status?: string }
export interface RzpWebhookEvent {
  event: string;
  payload?: { payment?: { entity?: RzpPaymentEntity }; refund?: { entity?: RzpRefundEntity } };
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly razorpay: RazorpayService,
    private readonly gateways: PaymentGatewayRegistry, private readonly tokens: TokenPaymentService,
    private readonly audit: SecurityAuditService,
    private readonly inventory: InventoryService,
    private readonly attribution: AttributionService,
    private readonly integrations: IntegrationsService,
    private readonly automation: TriggerService,
    private readonly recommendations: RecommendationsService,
    @InjectQueue(Q_AUTOMATION) private readonly shippingQueue: Queue,
    private readonly ledger: WalletLedgerService,
    private readonly topups: WalletTopupSettlementService,
  ) {}

  // ── create order (active gateway) ───────────────────────────────────────

  /** Billing/contact details for the gateway, from the order (guest or customer). */
  private contact(order: { guestEmail: string | null; guestPhone: string | null; shippingAddress: Prisma.JsonValue; billingAddress: Prisma.JsonValue; customer?: { email: string; firstName: string; lastName: string; phone: string | null } | null }) {
    const a = (order.billingAddress ?? order.shippingAddress ?? {}) as Record<string, string | undefined>;
    const sa = (order.shippingAddress ?? {}) as Record<string, string | undefined>;
    const name = `${a.firstName ?? sa.firstName ?? order.customer?.firstName ?? ""} ${a.lastName ?? sa.lastName ?? order.customer?.lastName ?? ""}`.trim() || "Customer";
    return {
      customerName: name,
      customerEmail: order.customer?.email ?? order.guestEmail ?? "",
      customerPhone: (a.phone ?? sa.phone ?? order.customer?.phone ?? order.guestPhone ?? "").toString(),
      billing: { address: [a.addressLine1, a.addressLine2].filter(Boolean).join(", ") || "NA", city: a.city ?? "NA", state: a.state ?? "NA", zip: a.pincode ?? "000000", country: a.country && a.country.length > 2 ? a.country : "India" },
    };
  }

  /** Unique per payment attempt (redirect gateways need a fresh transaction id each time): alphanumeric, ≤ 25 chars. */
  private attemptRef(orderNumber: string) {
    return `${orderNumber.replace(/[^A-Za-z0-9]/g, "")}A${Date.now().toString(36)}`.slice(-25);
  }

  private returnUrl(gateway: PaymentGatewayId, origin?: string) {
    const base = (process.env.API_PUBLIC_URL || origin || "").replace(/\/+$/, "");
    return base ? `${base}/api/v1/payments/return?gateway=${gateway}` : undefined;
  }

  async gatewayInfo() { return this.gateways.info(); }

  async createOrder(dto: CreatePaymentOrderDto, user?: AuthUser, origin?: string) {
    const candidates = await this.gateways.candidates(); // active, then fallback (configured ones only)
    let gateway = candidates[0]!;
    await gateway.assertConfigured(); // 503 "Payment not configured — contact support"
    const order = await this.prisma.order.findUnique({ where: { id: dto.orderId }, include: { customer: { select: { id: true, email: true, firstName: true, lastName: true, phone: true } } } });
    // Same 404 for "missing" and "not yours" so ids can't be probed.
    if (!order || !this.ownsOrder(order, user, dto.email)) throw new NotFoundException("Order not found");
    if (order.status !== OrderStatus.PENDING) throw new ConflictException(`Order is ${order.status}; payment cannot be started`);
    if (order.paymentStatus === PaymentStatus.PAID) throw new ConflictException("Order is already paid");

    const payment = await this.prisma.payment.findFirst({ where: { orderId: order.id, status: { not: PaymentTransactionStatus.CAPTURED }, provider: { not: "MANUAL" } }, orderBy: { createdAt: "desc" } });
    if (!payment) throw new ConflictException("No payable payment record for this order");

    // The payment row holds what is payable online: the order total minus any NutroPact Cash already applied.
    const amount = toPaise(payment.amount);
    const c = this.contact(order);
    const notes = { orderId: order.id, orderNumber: order.orderNumber };
    let providerOrderId: string | null = null;
    let created: Awaited<ReturnType<typeof gateway.createOrder>> | null = null;
    for (const [i, g] of candidates.entries()) {
      gateway = g;
      const provider = this.gateways.providerOf(g.id);
      providerOrderId = payment.provider === provider ? payment.providerOrderId : null; // Razorpay re-uses its open order; others get a fresh attempt
      created = null;
      try {
        if (!providerOrderId || g.id !== "razorpay") {
          created = await g.createOrder({ amount, currency: order.currency, orderId: g.id === "razorpay" ? order.orderNumber : this.attemptRef(order.orderNumber), notes, returnUrl: this.returnUrl(g.id, origin), ...c });
          providerOrderId = created.gatewayOrderId;
          await this.prisma.payment.update({ where: { id: payment.id }, data: { provider, providerOrderId, status: PaymentTransactionStatus.PENDING, failureReason: null } });
        }
        break;
      } catch (e) {
        if (i === candidates.length - 1) throw e;
        this.logger.warn(`Gateway ${g.id} could not create the payment for ${order.orderNumber} (${(e as Error).message}); trying the fallback gateway`);
      }
    }
    // A previous failed attempt may have flagged the order; a retry puts it back to PENDING.
    if (order.paymentStatus === PaymentStatus.FAILED) await this.prisma.order.update({ where: { id: order.id }, data: { paymentStatus: PaymentStatus.PENDING } });

    const base = { gateway: gateway.id, mode: gateway.getCheckoutMode(), gatewayOrderId: providerOrderId, amount, currency: order.currency, publicKey: await gateway.publicKey() };
    if (gateway.id === "razorpay") return { ...base, razorpayOrderId: providerOrderId, keyId: base.publicKey, checkoutData: created?.checkoutData }; // legacy fields kept for existing clients
    return { ...base, paymentUrl: created?.paymentUrl, checkoutData: created?.checkoutData };
  }

  /** Admin "Save & Test": a ₹1 order against the gateway (nothing is stored). Redirect gateways only prove the credentials/signing locally. */
  async testGateway(requested?: PaymentGatewayId) {
    const id = requested ?? (await this.gateways.activeId());
    const gateway = this.gateways.get(id);
    if (!(await gateway.isConfigured())) return { ok: false, gateway: id, message: "Not configured — save the credentials first" };
    try {
      const r = await gateway.createOrder({ amount: 100, currency: "INR", orderId: `TEST${Date.now().toString(36)}`.slice(0, 25), customerName: "NutroPact Test", customerEmail: "test@example.com", customerPhone: "9999999999", notes: { test: "true" }, returnUrl: this.returnUrl(id, "https://example.com") });
      const remote = gateway.getCheckoutMode() === "sdk";
      return { ok: true, gateway: id, mode: gateway.getCheckoutMode(), gatewayOrderId: r.gatewayOrderId, message: remote ? "₹1 test order created at the gateway" : "Signed request built successfully. This gateway validates the credentials on the first real payment." };
    } catch (e) {
      return { ok: false, gateway: id, message: (e as Error).message };
    }
  }

  // ── verify (browser callback) ───────────────────────────────────────────

  async verify(dto: VerifyPaymentDto) {
    await this.gateways.get("razorpay").assertConfigured();
    if (!(await this.razorpay.verifyCheckoutSignature(dto.razorpayOrderId, dto.razorpayPaymentId, dto.razorpaySignature))) {
      this.logger.warn(`Invalid payment signature for order ${dto.orderId}`);
      throw new BadRequestException({ message: "Payment signature verification failed", code: "INVALID_SIGNATURE" });
    }
    const payment = await this.prisma.payment.findFirst({ where: { orderId: dto.orderId, providerOrderId: dto.razorpayOrderId } });
    if (!payment) throw new NotFoundException("Payment not found for this order");

    await this.markPaid(payment.id, { providerPaymentId: dto.razorpayPaymentId });
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: dto.orderId }, select: { id: true, orderNumber: true, status: true, paymentStatus: true } });
    return { success: true, order };
  }

  /** Browser callback for SDK gateways other than Razorpay (Cashfree): the gateway is asked directly whether the order is PAID. */
  async verifyGateway(dto: { orderId: string; gatewayOrderId: string; gatewayPaymentId?: string; signature?: string; timestamp?: string; orderAmount?: string }) {
    const payment = await this.prisma.payment.findFirst({ where: { orderId: dto.orderId, providerOrderId: dto.gatewayOrderId } });
    const gateway = payment ? this.gateways.forProvider(payment.provider) : null;
    if (!payment || !gateway || gateway.id === "razorpay") throw new NotFoundException("Payment not found for this order");
    await gateway.assertConfigured();
    const r = await gateway.verifyPayment({ gatewayOrderId: dto.gatewayOrderId, gatewayPaymentId: dto.gatewayPaymentId ?? "", signature: dto.signature ?? "", extra: { ...(dto.timestamp ? { timestamp: dto.timestamp } : {}), ...(dto.orderAmount ? { orderAmount: dto.orderAmount } : {}) } });
    if (!r.verified) throw new BadRequestException({ message: "Payment could not be verified", code: "INVALID_SIGNATURE" });
    await this.settleVerified(payment, gateway.id, r);
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: dto.orderId }, select: { id: true, orderNumber: true, status: true, paymentStatus: true } });
    return { success: true, order };
  }

  /** Marks a gateway-verified payment as captured — after checking the paid amount matches what we asked for. */
  private async settleVerified(payment: { id: string; amount: Prisma.Decimal; providerOrderId: string | null }, gateway: PaymentGatewayId, r: VerifyPaymentResult) {
    if (r.amount !== undefined && Math.abs(r.amount - toPaise(payment.amount)) > 1) {
      this.audit.log("PAYMENT_AMOUNT_MISMATCH", { severity: "WARN", metadata: { gateway, paymentId: payment.id, expectedPaise: toPaise(payment.amount), gotPaise: r.amount } });
      throw new BadRequestException({ message: "Paid amount does not match the order", code: "AMOUNT_MISMATCH" });
    }
    await this.markPaid(payment.id, { providerPaymentId: r.gatewayPaymentId || `${gateway}_${payment.providerOrderId ?? payment.id}`, method: mapMethod(r.method) });
  }

  /**
   * PayU / CCAvenue / Cashfree redirect the browser back here. Verifies, updates the order and returns the storefront URL to
   * send the customer to. Never throws: any problem becomes the "payment failed" page.
   */
  async handleReturn(gatewayId: string, params: Record<string, string>, rawBody?: Buffer): Promise<string> {
    const store = (process.env.STOREFRONT_URL ?? process.env.FRONTEND_URL ?? "http://localhost:3000").split(",")[0]!.trim().replace(/\/+$/, "");
    // Even an unverifiable return can tell the checkout which kind of payment failed (the txnid is only used to pick the message).
    const failed = `${store}/checkout?payment=failed${this.tokens.isTokenRef(params.txnid ?? params.order_id) ? "&token=1" : ""}`;
    try {
      if (!(PAYMENT_GATEWAYS as readonly string[]).includes(gatewayId) || gatewayId === "razorpay") return failed;
      const gateway = this.gateways.get(gatewayId as PaymentGatewayId);
      if (!(await gateway.isConfigured())) return failed;
      const r = await gateway.parseReturn(params, rawBody);
      if (!r.verified || !r.gatewayOrderId) { this.audit.log("PAYMENT_RETURN_REJECTED", { severity: "WARN", metadata: { gateway: gatewayId, reason: r.reason } }); return failed; }
      const payment = await this.prisma.payment.findFirst({ where: { providerOrderId: r.gatewayOrderId, provider: this.gateways.providerOf(gateway.id) }, include: { order: { select: { orderNumber: true } } } });
      if (!payment) {
        // A NutroPact Cash top-up?
        const topup = await this.topups.find(r.gatewayOrderId);
        if (topup) {
          if (r.paid && (await this.topups.settle(topup, { gatewayPaymentId: r.gatewayPaymentId ?? `${gateway.id}_${r.gatewayOrderId}`, amountPaise: r.amount })) !== "AMOUNT_MISMATCH") return `${store}/account/wallet?topup=success`;
          if (!r.paid) await this.topups.fail(r.gatewayOrderId, r.reason ?? "Payment failed");
          return `${store}/account/wallet?topup=failed`;
        }
        // Not an order payment: a partial-COD TOKEN (the order is created after it). Record it; the checkout page picks it up.
        const store2 = `${store}/checkout`;
        if (r.paid && (await this.tokens.recordPaid(r.gatewayOrderId, { gatewayPaymentId: r.gatewayPaymentId ?? `${gateway.id}_${r.gatewayOrderId}`, amount: r.amount, method: r.method })) && (await this.tokens.status(r.gatewayOrderId))?.paid) return `${store2}?tokenOrder=${encodeURIComponent(r.gatewayOrderId)}&tokenPaid=1`;
        return this.tokens.isTokenRef(r.gatewayOrderId) ? `${store2}?payment=failed&token=1` : failed;
      }
      if (r.paid) {
        await this.settleVerified(payment, gateway.id, { verified: true, amount: r.amount, gatewayPaymentId: r.gatewayPaymentId, method: r.method });
        return `${store}/checkout/success/${payment.order.orderNumber}`;
      }
      await this.failPayment(r.gatewayOrderId, r.reason ?? "Payment failed", r.method);
      return failed;
    } catch (e) {
      this.logger.warn(`payment return handling failed (${gatewayId}): ${(e as Error).message}`);
      return failed;
    }
  }

  /**
   * Idempotent capture. Verify callback and webhook can both arrive (in any order, or twice):
   * only the call that flips the payment to CAPTURED confirms the order and commits stock.
   */
  async markPaid(paymentId: string, p: { providerPaymentId: string; method?: PaymentMethodType }) {
    let paidOrderId: string | undefined;
    let confirmedNow = false;
    await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      paidOrderId = payment.orderId;
      const flipped = await tx.payment.updateMany({
        where: { id: paymentId, status: { not: PaymentTransactionStatus.CAPTURED } },
        data: { status: PaymentTransactionStatus.CAPTURED, providerPaymentId: p.providerPaymentId, method: p.method, capturedAt: new Date(), failureReason: null },
      });
      if (flipped.count === 0) {
        if (p.method) await tx.payment.updateMany({ where: { id: paymentId, method: null }, data: { method: p.method } }); // webhook may know the method
        return;
      }

      const confirmed = await tx.order.updateMany({
        where: { id: payment.orderId, status: OrderStatus.PENDING, paymentStatus: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] } },
        data: { status: OrderStatus.CONFIRMED, paymentStatus: PaymentStatus.PAID },
      });
      if (confirmed.count === 1) {
        confirmedNow = true;
        const items = await tx.orderItem.findMany({ where: { orderId: payment.orderId } });
        for (const it of items) await this.inventory.commitReservation(it.variantId, it.quantity, tx);
        await tx.orderStatusHistory.create({ data: { orderId: payment.orderId, fromStatus: OrderStatus.PENDING, toStatus: OrderStatus.CONFIRMED, note: "Payment captured", createdBy: "payment" } });
        return;
      }

      // Paid after the order was cancelled/expired: keep the money trail, flag for an admin refund.
      await tx.order.updateMany({ where: { id: payment.orderId, paymentStatus: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] } }, data: { paymentStatus: PaymentStatus.PAID } });
      await tx.$executeRaw`UPDATE "Order" SET "metadata" = jsonb_set(COALESCE("metadata", '{}'::jsonb), '{refundRequired}', 'true'::jsonb) WHERE "id" = ${payment.orderId}`;
      await tx.orderStatusHistory.create({ data: { orderId: payment.orderId, fromStatus: null, toStatus: OrderStatus.CANCELLED, note: "Payment captured after the order was no longer payable — refund required", createdBy: "payment" } });
      this.logger.warn(`Payment ${paymentId} captured for non-pending order ${payment.orderId}; refund required`);
    });
    // Attribution runs after the payment is committed; it only records a conversion when a real click/impression exists.
    if (paidOrderId) { this.attribution.attributeInBackground(paidOrderId); this.integrations.onOrderConfirmedInBackground(paidOrderId); this.automation.fireOrderPlaced(paidOrderId); this.recommendations.markConvertedInBackground(paidOrderId); }
    // Prepaid order confirmed → start the shipping pipeline. Fire-and-forget: it must never affect the payment response.
    if (paidOrderId && confirmedNow) this.shippingQueue.add({ orderId: paidOrderId, stage: "START" }, { jobId: `start-${paidOrderId}`, removeOnComplete: true, removeOnFail: 50, attempts: 1 }).catch((e: Error) => this.logger.error(`could not enqueue shipping for ${paidOrderId}: ${e.message}`));
  }

  // ── webhook ─────────────────────────────────────────────────────────────

  /** Which gateway sent this notification: ?gateway=, else by signature header / body shape, else the active gateway. */
  private async detectGateway(rawBody: Buffer | undefined, headers: Record<string, string | undefined>, hint?: string): Promise<PaymentGatewayId> {
    if (hint && (PAYMENT_GATEWAYS as readonly string[]).includes(hint)) return hint as PaymentGatewayId;
    if (headers["x-razorpay-signature"]) return "razorpay";
    if (headers["x-webhook-signature"]) return "cashfree";
    const body = rawBody?.toString("utf8") ?? "";
    if (/(^|&)encResp=/.test(body)) return "ccavenue";
    if (/(^|&)mihpayid=/.test(body) || /(^|&)hash=/.test(body)) return "payu";
    return this.gateways.activeId();
  }

  /** One endpoint for every gateway. Authentication is each gateway's own signature/hash/encryption — never a JWT. */
  async handleWebhook(rawBody: Buffer | undefined, headers: Record<string, string | undefined>, hint?: string) {
    const id = await this.detectGateway(rawBody, headers, hint);
    if (id === "razorpay") return this.handleRazorpayWebhook(rawBody, headers["x-razorpay-signature"]);
    const gateway = this.gateways.get(id);
    if (!rawBody || !(await gateway.verifyWebhook(rawBody, headers["x-webhook-signature"] ?? "", headers))) throw new UnauthorizedException("Invalid webhook signature");
    let events: GatewayEvent[];
    try { events = await gateway.parseWebhook(rawBody); } catch { throw new BadRequestException("Malformed webhook body"); }
    for (const e of events) await this.applyGatewayEvent(id, e);
    return { received: true };
  }

  private async applyGatewayEvent(id: PaymentGatewayId, e: GatewayEvent) {
    const provider = this.gateways.providerOf(id);
    if (e.kind === "paid") {
      const payment = e.gatewayOrderId ? await this.prisma.payment.findFirst({ where: { providerOrderId: e.gatewayOrderId, provider } }) : null;
      if (!payment) {
        const topup = await this.topups.find(e.gatewayOrderId);
        if (topup) { await this.topups.settle(topup, { gatewayPaymentId: e.gatewayPaymentId ?? `${id}_${e.gatewayOrderId}`, amountPaise: e.amount }); return; } // NutroPact Cash top-up (idempotent)
        if (e.gatewayOrderId && (await this.tokens.recordPaid(e.gatewayOrderId, { gatewayPaymentId: e.gatewayPaymentId ?? `${id}_${e.gatewayOrderId}`, amount: e.amount, method: e.method }))) return; // partial-COD token: only the token is paid
        return this.logger.warn(`${id} paid event for unknown order`);
      }
      try { await this.settleVerified(payment, id, { verified: true, amount: e.amount, gatewayPaymentId: e.gatewayPaymentId, method: e.method }); }
      catch (err) { this.logger.warn(`${id} paid event rejected: ${(err as Error).message}`); }
    } else if (e.kind === "failed") {
      if (e.gatewayOrderId) await this.failPayment(e.gatewayOrderId, e.reason ?? "Payment failed", e.method);
    } else if (e.kind === "refund" && e.refundId && e.refundProcessed) {
      await this.onRefundProcessed({ id: e.refundId });
    }
  }

  async handleRazorpayWebhook(rawBody: Buffer | undefined, signature: string | undefined) {
    await this.razorpay.assertWebhookConfigured();
    if (!rawBody || !signature || !(await this.razorpay.verifyWebhookSignature(rawBody, signature))) {
      throw new UnauthorizedException("Invalid webhook signature");
    }
    let event: RzpWebhookEvent;
    try {
      event = JSON.parse(rawBody.toString("utf8"), safeReviver) as RzpWebhookEvent; // parsed only AFTER the signature check
    } catch {
      throw new BadRequestException("Malformed webhook body");
    }

    switch (event.event) {
      case "payment.captured": await this.onPaymentCaptured(event.payload?.payment?.entity); break;
      case "payment.failed": await this.onPaymentFailed(event.payload?.payment?.entity); break;
      case "refund.processed": await this.onRefundProcessed(event.payload?.refund?.entity); break;
      default:
        this.logger.log(`Ignoring unhandled Razorpay event "${String(event.event).slice(0, 60)}"`); // unknown events are acknowledged, never a 500
    }
    return { received: true };
  }

  private async onPaymentCaptured(entity?: RzpPaymentEntity) {
    if (!entity?.order_id) return this.logger.warn("payment.captured without order_id");
    const payment = await this.prisma.payment.findFirst({ where: { providerOrderId: entity.order_id } });
    if (!payment) {
      const topup = await this.topups.find(entity.order_id);
      if (topup) { await this.topups.settle(topup, { gatewayPaymentId: entity.id, amountPaise: entity.amount }); return; } // NutroPact Cash top-up (idempotent)
      if (await this.tokens.recordPaid(entity.order_id, { gatewayPaymentId: entity.id, amount: entity.amount, method: entity.method })) return; // partial-COD token
      return this.logger.warn(`payment.captured for unknown Razorpay order ${entity.order_id}`);
    }
    await this.markPaid(payment.id, { providerPaymentId: entity.id, method: mapMethod(entity.method) });
  }

  private async onPaymentFailed(entity?: RzpPaymentEntity) {
    if (!entity?.order_id) return;
    await this.failPayment(entity.order_id, (entity.error_description ?? entity.error_code ?? "Payment failed").slice(0, 500), entity.method);
  }

  /** Never downgrades a captured payment. */
  private async failPayment(providerOrderId: string, reason: string, method?: string) {
    const payment = await this.prisma.payment.findFirst({ where: { providerOrderId } });
    if (!payment) return this.topups.fail(providerOrderId, reason); // a top-up, or nothing of ours
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.payment.updateMany({
        where: { id: payment.id, status: { not: PaymentTransactionStatus.CAPTURED } },
        data: { status: PaymentTransactionStatus.FAILED, failureReason: reason.slice(0, 500), method: mapMethod(method) },
      });
      if (n.count === 1) await tx.order.updateMany({ where: { id: payment.orderId, paymentStatus: PaymentStatus.PENDING }, data: { paymentStatus: PaymentStatus.FAILED } });
    });
  }

  private async onRefundProcessed(entity?: RzpRefundEntity) {
    if (!entity?.id) return;
    const refund = await this.prisma.refund.findUnique({ where: { providerRefundId: entity.id } });
    if (!refund) return this.logger.warn(`refund.processed for unknown refund ${entity.id}`);
    await this.prisma.$transaction(async (tx) => {
      await tx.refund.updateMany({ where: { id: refund.id, status: { not: RefundStatus.PROCESSED } }, data: { status: RefundStatus.PROCESSED, processedAt: new Date() } });
      await this.syncRefundState(tx, refund.orderId, refund.paymentId);
    });
  }

  // ── admin refund ────────────────────────────────────────────────────────

  /** `admin` null = system-initiated (e.g. RTO automation). */
  async refund(orderId: string, dto: RefundDto, admin: AuthUser | null) {
    if (dto.destination === "WALLET") return this.refundToWallet(orderId, dto, admin);
    const payment = await this.prisma.payment.findFirst({ where: { orderId, status: { in: [PaymentTransactionStatus.CAPTURED, PaymentTransactionStatus.REFUNDED] }, providerPaymentId: { not: null } }, orderBy: { capturedAt: "desc" } });
    if (!payment?.providerPaymentId) throw new NotFoundException("No captured payment found for this order");
    // Refund through the gateway that TOOK the payment (not necessarily the one that is active now).
    const gateway = this.gateways.forProvider(payment.provider);
    if (!gateway) throw new BadRequestException("This payment cannot be refunded through a gateway");
    if (gateway.id !== "ccavenue") await gateway.assertConfigured(); // CCAvenue refunds are manual and need no API credentials

    // Reserve the refund amount under a row lock so concurrent requests can't over-refund.
    const refund = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${payment.id} FOR UPDATE`;
      const committed = await tx.refund.aggregate({ where: { paymentId: payment.id, status: { in: [RefundStatus.PENDING, RefundStatus.PROCESSED] } }, _sum: { amount: true } });
      const remaining = new Prisma.Decimal(payment.amount).minus(committed._sum.amount ?? 0);
      if (new Prisma.Decimal(dto.amount).gt(remaining)) throw new BadRequestException(`Refund exceeds refundable amount (₹${remaining.toFixed(2)} remaining)`);
      const created = await tx.refund.create({ data: { paymentId: payment.id, orderId, amount: dto.amount, reason: dto.reason, status: RefundStatus.PENDING } });
      await tx.auditLog.create({ data: { adminUserId: admin?.id ?? null, action: "REFUND_INITIATED", entity: "Refund", entityId: created.id, after: toJson({ orderId, amount: dto.amount, reason: dto.reason }) } });
      return created;
    });

    try {
      const rzp = await gateway.processRefund({ gatewayPaymentId: payment.providerPaymentId, gatewayOrderId: payment.providerOrderId ?? undefined, amount: toPaise(dto.amount), reason: dto.reason, refundRef: refund.id, notes: { orderId } });
      const processed = rzp.status === "processed";
      await this.prisma.$transaction(async (tx) => {
        await tx.refund.update({ where: { id: refund.id }, data: { providerRefundId: rzp.refundId, status: processed ? RefundStatus.PROCESSED : RefundStatus.PENDING, processedAt: processed ? new Date() : null } });
        await this.syncRefundState(tx, orderId, payment.id);
      });
    } catch (e) {
      await this.prisma.refund.update({ where: { id: refund.id }, data: { status: RefundStatus.FAILED } }); // frees the reserved amount
      throw e;
    }
    return this.prisma.refund.findUniqueOrThrow({ where: { id: refund.id } });
  }

  /**
   * Recomputes refund state. The payment is REFUNDED once its processed refunds cover it; the ORDER compares everything refunded
   * (gateway refunds + wallet-paid money given back) with everything paid (captured payments + NutroPact Cash): full → REFUNDED,
   * partial → PARTIALLY_REFUNDED. A cancelled order stays CANCELLED.
   */
  async syncRefundState(tx: Prisma.TransactionClient, orderId: string, paymentId?: string) {
    if (paymentId) {
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      const done = await tx.refund.aggregate({ where: { paymentId, status: RefundStatus.PROCESSED }, _sum: { amount: true } });
      if (new Prisma.Decimal(done._sum.amount ?? 0).gte(payment.amount) && payment.status !== PaymentTransactionStatus.REFUNDED) await tx.payment.update({ where: { id: paymentId }, data: { status: PaymentTransactionStatus.REFUNDED } });
    }
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, paymentStatus: true, walletPaise: true } });
    const payments = await tx.payment.findMany({ where: { orderId, status: { in: [PaymentTransactionStatus.CAPTURED, PaymentTransactionStatus.REFUNDED] } }, select: { amount: true } });
    const processed = await tx.refund.aggregate({ where: { orderId, status: RefundStatus.PROCESSED }, _sum: { amount: true } });
    const back = await this.ledger.returnedForOrder(tx, orderId);
    const paidPaise = payments.reduce((n, p) => n + toPaise(p.amount), 0) + order.walletPaise;
    const refundedPaise = toPaise(processed._sum.amount ?? 0) + back.cashPaise + back.promoPaise;
    if (refundedPaise <= 0) return;
    const full = refundedPaise >= paidPaise;
    const paymentStatus = full ? PaymentStatus.REFUNDED : PaymentStatus.PARTIALLY_REFUNDED;
    if (order.paymentStatus === paymentStatus) return;

    const nextStatus = order.status === OrderStatus.CANCELLED ? order.status : full ? OrderStatus.REFUNDED : OrderStatus.PARTIALLY_REFUNDED;
    await tx.order.update({ where: { id: orderId }, data: { paymentStatus, status: nextStatus } });
    await tx.orderStatusHistory.create({ data: { orderId, fromStatus: order.status, toStatus: nextStatus, note: full ? "Fully refunded" : `Partially refunded (₹${(refundedPaise / 100).toFixed(2)})`, createdBy: "payment" } });
  }

  // ── NutroPact Cash refunds ─────────────────────────────────────────────

  /** Gateway money still refundable per captured payment (captured minus pending/processed refunds), largest first. */
  private async refundablePayments(tx: Prisma.TransactionClient, orderId: string) {
    const payments = await tx.payment.findMany({ where: { orderId, status: { in: [PaymentTransactionStatus.CAPTURED, PaymentTransactionStatus.REFUNDED] }, provider: { not: "MANUAL" } }, orderBy: { capturedAt: "desc" } });
    const out: Array<{ id: string; refundablePaise: number }> = [];
    for (const p of payments) {
      const committed = await tx.refund.aggregate({ where: { paymentId: p.id, status: { in: [RefundStatus.PENDING, RefundStatus.PROCESSED] } }, _sum: { amount: true } });
      const left = toPaise(p.amount) - toPaise(committed._sum.amount ?? 0);
      if (left > 0) out.push({ id: p.id, refundablePaise: left });
    }
    return out;
  }

  /** Refund of online-paid money into the customer's NutroPact Cash: a PROCESSED Refund row (no gateway call) + a cash credit. */
  private async creditPaymentRefund(tx: Prisma.TransactionClient, o: { id: string; orderNumber: string; customerId: string }, paymentId: string, amountPaise: number, n: number, reason: string, actor: string) {
    const refund = await tx.refund.create({ data: { paymentId, orderId: o.id, amount: amountPaise / 100, reason: `${reason} (to NutroPact Cash)`, status: RefundStatus.PROCESSED, processedAt: new Date() } });
    const credit = await this.ledger.refundPaymentToWallet(tx, { orderId: o.id, orderNumber: o.orderNumber, customerId: o.customerId, amountPaise, n, paymentId, reason, actor });
    await tx.refund.update({ where: { id: refund.id }, data: { providerRefundId: `wallet:${credit.transaction.id}` } });
    await this.syncRefundState(tx, o.id, paymentId);
    return refund;
  }

  /**
   * Cancel / RTO money movement, in ONE transaction (the caller's when given): wallet-paid money always goes back to the wallet;
   * online-paid money (when `refundOnline`) goes to the wallet if Admin → Wallet → refunds says so, otherwise it is reported back as
   * `onlineRefundRequiredPaise` for the gateway / staff. Idempotent: the Order row is locked and only what is left is refunded,
   * under keys refund:<orderId>:<n>[...].
   */
  async settleOrderRefund(orderId: string, opts: { reason: string; actor: string; refundOnline: boolean; onlineCapPaise?: number; tx?: Prisma.TransactionClient }) {
    const run = async (tx: Prisma.TransactionClient) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { id: true, orderNumber: true, customerId: true, walletCashPaise: true, walletPromoPaise: true } });
      const n = await this.ledger.nextRefundEvent(tx, orderId);
      const wallet = await this.ledger.returnOrderWallet(tx, o, n, { reason: opts.reason, actor: opts.actor });
      let toWallet = 0; let required = 0;
      if (opts.refundOnline) {
        const settings = await loadWalletSettings(tx);
        const audience = await walletAudience(tx, settings);   // staff-only test mode: other customers still get gateway refunds
        let cap = opts.onlineCapPaise ?? Infinity;
        for (const p of await this.refundablePayments(tx, orderId)) {
          const amt = Math.min(p.refundablePaise, cap); if (amt <= 0) break; cap -= amt;
          if (settings.config.refunds.defaultDestination === "WALLET" && o.customerId && (await audience(o.customerId))) {
            await this.creditPaymentRefund(tx, { ...o, customerId: o.customerId }, p.id, amt, n, opts.reason, opts.actor); toWallet += amt;
          } else required += amt;
        }
      }
      if (wallet.cashPaise + wallet.promoPaise > 0) await this.syncRefundState(tx, orderId);
      return { walletReturnedPaise: wallet.cashPaise + wallet.promoPaise, onlineToWalletPaise: toWallet, onlineRefundRequiredPaise: required };
    };
    const r = opts.tx ? await run(opts.tx) : await this.prisma.$transaction(run, { timeout: 20_000, maxWait: 10_000 });
    return r;
  }

  /** Admin refund with destination WALLET: online-paid money credited to NutroPact Cash instead of the gateway. */
  private async refundToWallet(orderId: string, dto: RefundDto, admin: AuthUser | null) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      const o = await tx.order.findUnique({ where: { id: orderId }, select: { id: true, orderNumber: true, customerId: true } });
      if (!o) throw new NotFoundException("Order not found");
      if (!o.customerId) throw new BadRequestException("Guest orders can't be refunded to NutroPact Cash");
      const payable = await this.refundablePayments(tx, orderId);
      const want = toPaise(dto.amount);
      const total = payable.reduce((n, p) => n + p.refundablePaise, 0);
      if (!payable.length) throw new NotFoundException("No captured payment found for this order");
      if (want > total) throw new BadRequestException(`Refund exceeds refundable amount (₹${(total / 100).toFixed(2)} remaining)`);
      const n = await this.ledger.nextRefundEvent(tx, orderId);
      let left = want; let last: Awaited<ReturnType<PaymentsService["creditPaymentRefund"]>> | null = null;
      for (const p of payable) {
        const amt = Math.min(p.refundablePaise, left); if (amt <= 0) break; left -= amt;
        last = await this.creditPaymentRefund(tx, { ...o, customerId: o.customerId }, p.id, amt, n, dto.reason, admin?.id ?? "system");
      }
      await tx.auditLog.create({ data: { adminUserId: admin?.id ?? null, action: "REFUND_TO_WALLET", entity: "Order", entityId: orderId, after: toJson({ amount: dto.amount, reason: dto.reason }) } });
      return last!;
    });
  }

  /** Admin: give back part (or all) of the wallet-paid money on an order (e.g. a returned item). */
  async returnWalletPaid(orderId: string, amountPaise: number | undefined, reason: string, admin: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      const o = await tx.order.findUnique({ where: { id: orderId }, select: { id: true, orderNumber: true, customerId: true, walletCashPaise: true, walletPromoPaise: true } });
      if (!o) throw new NotFoundException("Order not found");
      if (!o.customerId || o.walletCashPaise + o.walletPromoPaise <= 0) throw new BadRequestException("Nothing on this order was paid with NutroPact Cash");
      const n = await this.ledger.nextRefundEvent(tx, orderId);
      const r = await this.ledger.returnOrderWallet(tx, o, n, { amountPaise, reason, actor: admin.id });
      if (r.cashPaise + r.promoPaise <= 0) throw new BadRequestException("All wallet-paid money on this order was already returned");
      await this.syncRefundState(tx, orderId);
      await tx.auditLog.create({ data: { adminUserId: admin.id, action: "WALLET_RETURN", entity: "Order", entityId: orderId, after: toJson({ ...r, reason }) } });
      return { orderId, returnedCashPaise: r.cashPaise, returnedPromoPaise: r.promoPaise };
    });
  }

  private ownsOrder(order: { customerId: string | null; guestEmail: string | null }, user: AuthUser | undefined, email?: string): boolean {
    if (order.customerId) return user?.type === "customer" && user.id === order.customerId;
    return !!email && !!order.guestEmail && order.guestEmail.toLowerCase() === email.toLowerCase();
  }
}
