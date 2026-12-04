import { RecommendationsService } from "../recommendations/recommendations.service";
import { TriggerService } from "../automation/trigger.service";
import { AttributionService } from "../advertising/attribution/attribution.service";
import { IntegrationsService } from "../integrations/integrations.service";
import type { AdContext } from "../integrations/integrations.types";
import { IdentityService } from "../analytics/identity.service";
import { CacheService, customer360Key } from "../../common/cache/cache.service";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { FulfillmentStatus, OrderStatus, PaymentStatus, PaymentProvider, PaymentTransactionStatus, Prisma, PrismaClient } from "@nutropact/database";
import { randomUUID } from "node:crypto";
import { paginated, PaginationDto, skipTake } from "../../common/dto/pagination.dto";
import type { AddressDto } from "../../common/dto/address.dto";
import type { AuthUser } from "../../common/types/auth-user";
import { toJson } from "../../common/utils/json.util";
import { CartRef, CartService } from "../cart/cart.service";
import { CouponsService } from "../coupons/coupons.service";
import { InventoryService } from "../inventory/inventory.service";
import type { AdminOrderQueryDto, CreateOrderDto, TrackOrderQueryDto, UpdateFulfillmentDto, UpdateOrderStatusDto } from "./dto/order.dto";

const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Allowed manual transitions. REFUNDED states are only ever set by the refund flow. */
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
  REFUNDED: [],
  PARTIALLY_REFUNDED: [],
};

// Customers must never see internal notes (metadata) or which admin did what.
const CUSTOMER_ORDER_ARGS = {
  omit: { metadata: true },
  include: {
    items: true,
    statusHistory: { select: { toStatus: true, note: true, createdAt: true }, orderBy: { createdAt: "asc" as const } },
    payments: { select: { id: true, provider: true, status: true, method: true, amount: true, currency: true, capturedAt: true, failureReason: true } },
    refunds: { select: { id: true, amount: true, status: true, processedAt: true, createdAt: true } },
  },
} satisfies Prisma.OrderDefaultArgs;

type Actor = { type: "customer" | "admin" | "system"; id?: string };

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly cart: CartService,
    private readonly inventory: InventoryService,
    private readonly coupons: CouponsService,
    private readonly automation: TriggerService,
    private readonly recommendations: RecommendationsService,
    private readonly identity: IdentityService,
    private readonly cache: CacheService,
    private readonly attribution: AttributionService,
    private readonly integrations: IntegrationsService,
  ) {}

  // ── create ──────────────────────────────────────────────────────────────

  async create(user: AuthUser | undefined, ref: CartRef, dto: CreateOrderDto, anonymousId?: string, ad?: AdContext) {
    const customerId = user?.type === "customer" ? user.id : undefined;
    if (!customerId && !dto.guestEmail) throw new BadRequestException("guestEmail is required for guest checkout");
    if (!!dto.shippingAddressId === !!dto.shippingAddress) throw new BadRequestException("Provide exactly one of shippingAddressId or shippingAddress");
    if (dto.billingAddressId && dto.billingAddress) throw new BadRequestException("Provide only one of billingAddressId or billingAddress");

    // The caller must own the cart (customer id, or the guest token).
    const cart = await this.cart.findOwned(ref, dto.cartId);
    const items = await this.prisma.cartItem.findMany({
      where: { cartId: cart.id }, orderBy: { addedAt: "asc" },
      include: { variant: { include: { product: { select: { id: true, name: true, isActive: true } }, images: { orderBy: { sortOrder: "asc" }, take: 1 } } }, product: { select: { images: { orderBy: { sortOrder: "asc" }, take: 1 } } } },
    });
    if (!items.length) throw new BadRequestException("Your cart is empty");

    const shippingAddress = await this.resolveAddress(customerId, dto.shippingAddressId, dto.shippingAddress);
    const billingAddress = dto.billingAddressId || dto.billingAddress ? await this.resolveAddress(customerId, dto.billingAddressId, dto.billingAddress) : shippingAddress;

    // Price from the CURRENT variant price — never trust priceAtAdd or the client.
    const lines = items.map((i) => {
      if (!i.variant.isActive || !i.variant.product.isActive) {
        throw new ConflictException({ message: `"${i.variant.product.name}" is no longer available`, code: "ITEM_UNAVAILABLE", itemId: i.id });
      }
      const price = Number(i.variant.price);
      return { item: i, price, total: money(price * i.quantity) };
    });
    const subtotal = money(lines.reduce((s, l) => s + l.total, 0));

    let discountAmount = 0;
    let freeShipping = false;
    let couponId: string | undefined;
    const code = await this.cart.appliedCode(cart.id);
    if (code) {
      const res = await this.coupons.evaluate(code, { orderAmount: subtotal, customerId, lines: lines.map((l) => ({ productId: l.item.productId, total: l.total })) });
      if (!res.valid) throw new ConflictException({ message: res.message, code: "COUPON_INVALID" });
      discountAmount = res.discountAmount;
      freeShipping = res.freeShipping;
      couponId = res.couponId;
    }
    const shippingAmount = await this.shipping(money(subtotal - discountAmount), freeShipping);
    const taxAmount = 0; // TODO(Phase 2): GST. Catalogue prices are treated as tax-inclusive for now.
    const totalAmount = money(subtotal - discountAmount + shippingAmount + taxAmount);
    if (totalAmount <= 0) throw new BadRequestException("Order total must be greater than zero"); // TODO: zero-value (100% discount) orders

    // Spread the discount over lines proportionally; remainder goes to the last line so the sum is exact.
    let allocated = 0;
    const lineDiscounts = lines.map((l, idx) => {
      const d = idx === lines.length - 1 ? money(discountAmount - allocated) : money((discountAmount * l.total) / (subtotal || 1));
      allocated = money(allocated + d);
      return d;
    });

    const order = await this.prisma.$transaction(
      async (tx) => {
        const orderNumber = await this.nextOrderNumber(tx);
        const created = await tx.order.create({
          data: {
            orderNumber, customerId: customerId ?? null,
            guestEmail: customerId ? null : dto.guestEmail, guestPhone: customerId ? null : dto.guestPhone,
            subtotal, discountAmount, shippingAmount, taxAmount, totalAmount, currency: "INR",
            // Remembered (only when the visitor consented, i.e. the header was sent) so ad attribution can find clicks for guest orders too.
            ...(anonymousId || ad ? { metadata: toJson({ ...(anonymousId ? { anonymousId } : {}), ...(ad ? { adContext: ad } : {}) }) } : {}), // adContext only exists for buyers who consented to ad tracking (the storefront sends X-Ad-Cookies only then)
            notes: dto.notes, shippingAddress: toJson(shippingAddress), billingAddress: toJson(billingAddress),
            items: {
              create: lines.map((l, idx) => ({
                productId: l.item.productId, variantId: l.item.variantId, sku: l.item.variant.sku,
                name: `${l.item.variant.product.name} — ${l.item.variant.name}`,
                imageUrl: l.item.variant.images[0]?.url ?? l.item.product.images[0]?.url ?? null,
                price: l.price, quantity: l.item.quantity, discountAmount: lineDiscounts[idx] ?? 0, totalAmount: money(l.total - (lineDiscounts[idx] ?? 0)),
              })),
            },
            statusHistory: { create: { fromStatus: null, toStatus: OrderStatus.PENDING, note: "Order placed", createdBy: customerId ?? "guest" } },
            payments: { create: { provider: PaymentProvider.RAZORPAY, amount: totalAmount, currency: "INR", status: PaymentTransactionStatus.PENDING } },
          },
          include: { payments: true },
        });

        // Lock-ordered reservation (sorted by variant) so concurrent checkouts can't deadlock.
        for (const l of [...lines].sort((a, b) => a.item.variantId.localeCompare(b.item.variantId))) {
          await this.inventory.reserveStock(l.item.variantId, l.item.quantity, created.id, tx);
        }
        if (couponId) await this.coupons.recordUsage(tx, { couponId, orderId: created.id, customerId, discountAmount });
        await this.cart.deleteCart(cart.id, tx);
        return created;
      },
      { timeout: 20_000, maxWait: 10_000 },
    );

    if (customerId) {
      void this.cache.del(customer360Key(customerId));
      this.identity.linkInBackground(anonymousId, customerId, "checkout");
    }
    const payment = order.payments[0];
    return {
      orderId: order.id, orderNumber: order.orderNumber, totalAmount: order.totalAmount, currency: order.currency,
      paymentDetails: { paymentId: payment?.id, provider: payment?.provider, amount: payment?.amount, currency: payment?.currency, status: payment?.status, nextStep: "POST /api/v1/payments/create-order" },
    };
  }

  // ── customer reads / cancel ─────────────────────────────────────────────

  async listForCustomer(customerId: string, q: PaginationDto) {
    const where: Prisma.OrderWhereInput = { customerId };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" }, omit: { metadata: true }, include: { items: { select: { id: true, name: true, imageUrl: true, quantity: true, price: true } } } }),
      this.prisma.order.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  async detailForCustomer(customerId: string, orderNumber: string) {
    const order = await this.prisma.order.findFirst({ where: { orderNumber, customerId }, ...CUSTOMER_ORDER_ARGS });
    if (!order) throw new NotFoundException("Order not found");
    return order;
  }

  async customerCancel(customerId: string, orderNumber: string) {
    const order = await this.prisma.order.findFirst({ where: { orderNumber, customerId }, select: { id: true } });
    if (!order) throw new NotFoundException("Order not found");
    await this.cancel(order.id, { type: "customer", id: customerId }, "Cancelled by customer");
    return this.detailForCustomer(customerId, orderNumber);
  }

  /** Guest tracking: needs BOTH the order number and the email on the order. Returns a minimal view. */
  async track(q: TrackOrderQueryDto) {
    const order = await this.prisma.order.findFirst({
      where: { orderNumber: q.orderNumber, OR: [{ guestEmail: { equals: q.email, mode: "insensitive" } }, { customer: { email: { equals: q.email, mode: "insensitive" } } }] },
      select: {
        orderNumber: true, status: true, paymentStatus: true, fulfillmentStatus: true, createdAt: true, subtotal: true, discountAmount: true, shippingAmount: true, totalAmount: true, currency: true,
        shippingAddress: true, metadata: true,
        items: { select: { name: true, sku: true, quantity: true, price: true, imageUrl: true } },
        statusHistory: { select: { toStatus: true, createdAt: true }, orderBy: { createdAt: "asc" } },
      },
    });
    if (!order) throw new NotFoundException("No order found for that email and order number");
    const { metadata, shippingAddress, ...rest } = order;
    const addr = shippingAddress as Partial<AddressDto> | null;
    return {
      ...rest,
      trackingNumber: (metadata as { trackingNumber?: string } | null)?.trackingNumber ?? null,
      shippingTo: { city: addr?.city ?? null, state: addr?.state ?? null, pincode: addr?.pincode ?? null }, // no street address / phone
    };
  }

  // ── shared state changes (also used by admin) ───────────────────────────

  /**
   * Cancels PENDING/CONFIRMED orders: releases reserved stock (unpaid) or restocks (paid),
   * reverses coupon usage and records history. Paid orders are flagged `refundRequired` for admin.
   */
  async cancel(orderId: string, actor: Actor, note: string) {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
      const claimed = await tx.order.updateMany({ where: { id: orderId, status: { in: [OrderStatus.PENDING, OrderStatus.CONFIRMED] } }, data: { status: OrderStatus.CANCELLED } });
      if (claimed.count === 0) {
        const exists = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
        if (!exists) throw new NotFoundException("Order not found");
        throw new ConflictException(`Orders in status ${exists.status} cannot be cancelled`);
      }
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
      const wasPaid = order.paymentStatus === PaymentStatus.PAID;
      for (const it of order.items) {
        if (wasPaid) await this.inventory.restock(it.variantId, it.quantity, tx);
        else await this.inventory.releaseStock(it.variantId, it.quantity, tx);
      }
      await this.coupons.releaseUsage(tx, orderId);
      await tx.payment.updateMany({ where: { orderId, status: PaymentTransactionStatus.PENDING }, data: { status: PaymentTransactionStatus.FAILED, failureReason: "Order cancelled" } });
      if (wasPaid) await tx.$executeRaw`UPDATE "Order" SET "metadata" = jsonb_set(COALESCE("metadata", '{}'::jsonb), '{refundRequired}', 'true'::jsonb) WHERE "id" = ${orderId}`;
      await tx.orderStatusHistory.create({
        data: { orderId, fromStatus: before?.status ?? null, toStatus: OrderStatus.CANCELLED, note: wasPaid ? `${note} — refund required` : note, createdBy: actor.id ?? actor.type },
      });
    });
    return { id: orderId, status: OrderStatus.CANCELLED };
  }

  // ── admin ───────────────────────────────────────────────────────────────

  async adminList(q: AdminOrderQueryDto) {
    const s = q.search?.trim();
    const where: Prisma.OrderWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.paymentStatus ? { paymentStatus: q.paymentStatus } : {}),
      ...(q.dateFrom || q.dateTo ? { createdAt: { ...(q.dateFrom ? { gte: q.dateFrom } : {}), ...(q.dateTo ? { lte: q.dateTo } : {}) } } : {}),
      ...(s ? { OR: [{ orderNumber: { contains: s, mode: "insensitive" } }, { guestEmail: { contains: s, mode: "insensitive" } }, { guestPhone: { contains: s } }, { customer: { OR: [{ email: { contains: s, mode: "insensitive" } }, { phone: { contains: s } }] } }] } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" }, omit: { metadata: true }, include: { customer: { select: { id: true, email: true, firstName: true, lastName: true } }, _count: { select: { items: true } } } }),
      this.prisma.order.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  async adminDetail(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        items: true, payments: true, refunds: true, couponUsages: { include: { coupon: { select: { code: true, name: true } } } },
        statusHistory: { orderBy: { createdAt: "asc" } },
        customer: { select: { id: true, email: true, phone: true, firstName: true, lastName: true } },
      },
    });
    if (!order) throw new NotFoundException("Order not found");
    return order;
  }

  async adminUpdateStatus(id: string, dto: UpdateOrderStatusDto, adminId: string) {
    const order = await this.prisma.order.findUnique({ where: { id }, select: { status: true, paymentStatus: true, customerId: true } });
    if (!order) throw new NotFoundException("Order not found");
    if (!TRANSITIONS[order.status].includes(dto.status)) {
      throw new ConflictException(`Cannot move an order from ${order.status} to ${dto.status}. Allowed: ${TRANSITIONS[order.status].join(", ") || "none"}`);
    }
    if (dto.status === OrderStatus.CANCELLED) {
      await this.cancel(id, { type: "admin", id: adminId }, dto.note ?? "Cancelled by admin");
    } else {
      // Unpaid orders (COD, bank transfer, payment gateway not configured) can still be confirmed by an admin, but only with a
      // written reason, which is stored in the status history and the audit log. TODO: dedicated COD / manual-payment flow.
      if (dto.status === OrderStatus.CONFIRMED && order.paymentStatus !== PaymentStatus.PAID && !dto.note?.trim()) {
        throw new ConflictException("This order is not paid. Add a note explaining why it is being confirmed (e.g. cash on delivery, bank transfer).");
      }
      await this.prisma.$transaction(async (tx) => {
        const moved = await tx.order.updateMany({
          where: { id, status: order.status },
          data: { status: dto.status, ...(dto.status === OrderStatus.DELIVERED ? { fulfillmentStatus: FulfillmentStatus.FULFILLED } : {}) },
        });
        if (moved.count === 0) throw new ConflictException("Order was modified concurrently, please retry");
        await tx.orderStatusHistory.create({ data: { orderId: id, fromStatus: order.status, toStatus: dto.status, note: dto.note, createdBy: adminId } });
        await tx.auditLog.create({ data: { adminUserId: adminId, action: "ORDER_STATUS", entity: "Order", entityId: id, before: toJson({ status: order.status }), after: toJson({ status: dto.status, note: dto.note }) } });
      });
    }
    if (order.customerId) void this.cache.del(customer360Key(order.customerId));
    if (dto.status === OrderStatus.CONFIRMED) { this.attribution.attributeInBackground(id); this.integrations.onOrderConfirmedInBackground(id); this.automation.fireOrderPlaced(id); this.recommendations.markConvertedInBackground(id); }
    if (dto.status === OrderStatus.DELIVERED) this.automation.fireOrderDelivered(id); // stub until Step 11
    return this.adminDetail(id);
  }

  async adminUpdateFulfillment(id: string, dto: UpdateFulfillmentDto, adminId: string) {
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.order.updateMany({ where: { id }, data: { fulfillmentStatus: dto.fulfillmentStatus } });
      if (n.count === 0) throw new NotFoundException("Order not found");
      if (dto.trackingNumber) {
        await tx.$executeRaw`UPDATE "Order" SET "metadata" = jsonb_set(COALESCE("metadata", '{}'::jsonb), '{trackingNumber}', to_jsonb(${dto.trackingNumber}::text)) WHERE "id" = ${id}`;
      }
      await tx.auditLog.create({ data: { adminUserId: adminId, action: "ORDER_FULFILLMENT", entity: "Order", entityId: id, after: toJson({ fulfillmentStatus: dto.fulfillmentStatus, trackingNumber: dto.trackingNumber }) } });
    });
    return this.adminDetail(id);
  }

  /** Internal notes live in metadata.internalNotes (append is a single atomic jsonb statement). */
  async adminAddNote(id: string, note: string, adminId: string) {
    const entry = JSON.stringify({ note, adminId, createdAt: new Date().toISOString() });
    const n = await this.prisma.$executeRaw`
      UPDATE "Order" SET "metadata" = jsonb_set(COALESCE("metadata", '{}'::jsonb), '{internalNotes}', COALESCE("metadata"->'internalNotes', '[]'::jsonb) || ${entry}::jsonb)
      WHERE "id" = ${id}`;
    if (n === 0) throw new NotFoundException("Order not found");
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id }, select: { metadata: true } });
    return { internalNotes: (order.metadata as { internalNotes?: unknown[] } | null)?.internalNotes ?? [] };
  }

  // ── helpers ─────────────────────────────────────────────────────────────

  /** NP-YYYYMMDD-XXXXX from an atomic per-day counter in Settings (rolls back with the order, so no gaps). Date is UTC. */
  private async nextOrderNumber(tx: Prisma.TransactionClient): Promise<string> {
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const rows = await tx.$queryRaw<{ value: string }[]>`
      INSERT INTO "Settings" ("id", "key", "value", "updatedAt") VALUES (${randomUUID()}, ${`order-seq:${day}`}, '1', NOW())
      ON CONFLICT ("key") DO UPDATE SET "value" = ("Settings"."value"::int + 1)::text, "updatedAt" = NOW()
      RETURNING "value"`;
    const seq = Number(rows[0]?.value);
    if (!Number.isInteger(seq)) throw new Error("Failed to allocate order number");
    return `NP-${day}-${String(seq).padStart(5, "0")}`;
  }

  /** Shipping rules come from Settings (no hardcoded business data). Missing keys → free shipping. */
  private async shipping(amountAfterDiscount: number, freeShippingCoupon: boolean): Promise<number> {
    if (freeShippingCoupon) return 0;
    const rows = await this.prisma.settings.findMany({ where: { key: { in: ["shipping.flat_rate", "shipping.free_above"] } } });
    const get = (k: string) => {
      const v = Number(rows.find((r) => r.key === k)?.value);
      return Number.isFinite(v) ? v : undefined;
    };
    const flat = get("shipping.flat_rate") ?? 0;
    const freeAbove = get("shipping.free_above");
    return freeAbove !== undefined && amountAfterDiscount >= freeAbove ? 0 : money(flat);
  }

  private async resolveAddress(customerId: string | undefined, id?: string, inline?: AddressDto) {
    if (inline) return { ...inline, country: inline.country ?? "IN" };
    if (!customerId) throw new ForbiddenException("Saved addresses require a logged-in customer; send the address inline");
    const a = await this.prisma.customerAddress.findFirst({ where: { id, customerId } });
    if (!a) throw new NotFoundException("Address not found");
    return { firstName: a.firstName, lastName: a.lastName, addressLine1: a.addressLine1, addressLine2: a.addressLine2 ?? undefined, city: a.city, state: a.state, pincode: a.pincode, country: a.country, phone: a.phone };
  }
}
