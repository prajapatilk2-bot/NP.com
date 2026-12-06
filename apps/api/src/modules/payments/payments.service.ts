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

const toPaise = (d: Prisma.Decimal | number) => new Prisma.Decimal(d).mul(100).toDecimalPlaces(0).toNumber();

const METHODS: Record<string, PaymentMethodType> = { upi: "UPI", card: "CARD", netbanking: "NETBANKING", wallet: "WALLET", cod: "COD" };
const mapMethod = (m?: string): PaymentMethodType | undefined => (m ? METHODS[m.toLowerCase()] ?? "OTHER" : undefined);

interface RzpPaymentEntity { id: string; order_id?: string; method?: string; error_description?: string; error_code?: string }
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
    private readonly inventory: InventoryService,
    private readonly attribution: AttributionService,
    private readonly integrations: IntegrationsService,
    private readonly automation: TriggerService,
    private readonly recommendations: RecommendationsService,
    @InjectQueue(Q_AUTOMATION) private readonly shippingQueue: Queue,
  ) {}

  // ── create Razorpay order ───────────────────────────────────────────────

  async createOrder(dto: CreatePaymentOrderDto, user?: AuthUser) {
    await this.razorpay.assertConfigured();
    const order = await this.prisma.order.findUnique({ where: { id: dto.orderId }, include: { customer: { select: { id: true } } } });
    // Same 404 for "missing" and "not yours" so ids can't be probed.
    if (!order || !this.ownsOrder(order, user, dto.email)) throw new NotFoundException("Order not found");
    if (order.status !== OrderStatus.PENDING) throw new ConflictException(`Order is ${order.status}; payment cannot be started`);
    if (order.paymentStatus === PaymentStatus.PAID) throw new ConflictException("Order is already paid");

    const payment = await this.prisma.payment.findFirst({ where: { orderId: order.id, provider: "RAZORPAY", status: { not: PaymentTransactionStatus.CAPTURED } }, orderBy: { createdAt: "desc" } });
    if (!payment) throw new ConflictException("No payable payment record for this order");

    const amount = toPaise(order.totalAmount);
    let providerOrderId = payment.providerOrderId;
    if (!providerOrderId) {
      const rzp = await this.razorpay.createOrder({ amountPaise: amount, currency: order.currency, receipt: order.orderNumber, notes: { orderId: order.id, orderNumber: order.orderNumber } });
      providerOrderId = rzp.id;
      await this.prisma.payment.update({ where: { id: payment.id }, data: { providerOrderId, status: PaymentTransactionStatus.PENDING, failureReason: null } });
    }
    // A previous failed attempt may have flagged the order; a retry puts it back to PENDING.
    if (order.paymentStatus === PaymentStatus.FAILED) await this.prisma.order.update({ where: { id: order.id }, data: { paymentStatus: PaymentStatus.PENDING } });

    return { razorpayOrderId: providerOrderId, amount, currency: order.currency, keyId: await this.razorpay.publicKeyId() };
  }

  // ── verify (browser callback) ───────────────────────────────────────────

  async verify(dto: VerifyPaymentDto) {
    await this.razorpay.assertConfigured();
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

  async handleWebhook(rawBody: Buffer | undefined, signature: string | undefined) {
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
    if (!payment) return this.logger.warn(`payment.captured for unknown Razorpay order ${entity.order_id}`);
    await this.markPaid(payment.id, { providerPaymentId: entity.id, method: mapMethod(entity.method) });
  }

  private async onPaymentFailed(entity?: RzpPaymentEntity) {
    if (!entity?.order_id) return;
    const payment = await this.prisma.payment.findFirst({ where: { providerOrderId: entity.order_id } });
    if (!payment) return;
    await this.prisma.$transaction(async (tx) => {
      // Never downgrade a captured payment.
      const n = await tx.payment.updateMany({
        where: { id: payment.id, status: { not: PaymentTransactionStatus.CAPTURED } },
        data: { status: PaymentTransactionStatus.FAILED, failureReason: (entity.error_description ?? entity.error_code ?? "Payment failed").slice(0, 500), method: mapMethod(entity.method) },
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
    await this.razorpay.assertConfigured();
    const payment = await this.prisma.payment.findFirst({ where: { orderId, status: { in: [PaymentTransactionStatus.CAPTURED, PaymentTransactionStatus.REFUNDED] }, providerPaymentId: { not: null } }, orderBy: { capturedAt: "desc" } });
    if (!payment?.providerPaymentId) throw new NotFoundException("No captured payment found for this order");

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
      const rzp = await this.razorpay.refund(payment.providerPaymentId, { amountPaise: toPaise(dto.amount), notes: { orderId, reason: dto.reason.slice(0, 200) } });
      const processed = rzp.status === "processed";
      await this.prisma.$transaction(async (tx) => {
        await tx.refund.update({ where: { id: refund.id }, data: { providerRefundId: rzp.id, status: processed ? RefundStatus.PROCESSED : RefundStatus.PENDING, processedAt: processed ? new Date() : null } });
        await this.syncRefundState(tx, orderId, payment.id);
      });
    } catch (e) {
      await this.prisma.refund.update({ where: { id: refund.id }, data: { status: RefundStatus.FAILED } }); // frees the reserved amount
      throw e;
    }
    return this.prisma.refund.findUniqueOrThrow({ where: { id: refund.id } });
  }

  /** Recomputes Order/Payment refund state from PROCESSED refunds (full → REFUNDED, partial → PARTIALLY_REFUNDED). */
  private async syncRefundState(tx: Prisma.TransactionClient, orderId: string, paymentId: string) {
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const processed = await tx.refund.aggregate({ where: { paymentId, status: RefundStatus.PROCESSED }, _sum: { amount: true } });
    const refunded = new Prisma.Decimal(processed._sum.amount ?? 0);
    if (refunded.lte(0)) return;
    const full = refunded.gte(payment.amount);
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, paymentStatus: true } });
    const paymentStatus = full ? PaymentStatus.REFUNDED : PaymentStatus.PARTIALLY_REFUNDED;
    if (full) await tx.payment.update({ where: { id: paymentId }, data: { status: PaymentTransactionStatus.REFUNDED } });
    if (order.paymentStatus === paymentStatus) return;

    // Don't overwrite CANCELLED (a cancelled+refunded order stays CANCELLED); otherwise reflect the refund.
    const nextStatus = order.status === OrderStatus.CANCELLED ? order.status : full ? OrderStatus.REFUNDED : OrderStatus.PARTIALLY_REFUNDED;
    await tx.order.update({ where: { id: orderId }, data: { paymentStatus, status: nextStatus } });
    await tx.orderStatusHistory.create({ data: { orderId, fromStatus: order.status, toStatus: nextStatus, note: full ? "Fully refunded" : `Partially refunded (₹${refunded.toFixed(2)})`, createdBy: "payment" } });
  }

  private ownsOrder(order: { customerId: string | null; guestEmail: string | null }, user: AuthUser | undefined, email?: string): boolean {
    if (order.customerId) return user?.type === "customer" && user.id === order.customerId;
    return !!email && !!order.guestEmail && order.guestEmail.toLowerCase() === email.toLowerCase();
  }
}
