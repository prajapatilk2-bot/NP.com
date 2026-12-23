import { InjectQueue } from "@nestjs/bull";
import type { Queue } from "bull";
import { PaymentGatewayRegistry } from "../payments/gateways/gateway.registry";
import { PaymentsService } from "../payments/payments.service";
import { WalletLedgerService } from "../wallet/wallet-ledger.service";
import { TokenPaymentService } from "../payments/token-payment.service";
import { Q_AUTOMATION } from "../shipping/shipping.constants";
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
import { type LoadedCartBundle, PromotionPricingService } from "../promotions/pricing/pricing.service";
import { allocate } from "../promotions/pricing/engine";
import { loadPartialConfig, methodOfOrder } from "../checkout/method-config";
import { type DeliverySpeed, type MethodCode, toPaise, toRupees } from "../checkout/pricing.engine";
import { PricingService } from "../checkout/pricing.service";
import { CouponsService } from "../coupons/coupons.service";
import { InventoryService } from "../inventory/inventory.service";
import type { AdminOrderQueryDto, CheckoutQuoteDto, CreateOrderDto, CreateTokenOrderDto, TrackOrderQueryDto, UpdateFulfillmentDto, UpdateOrderStatusDto } from "./dto/order.dto";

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

type CartItemsForPricing = Awaited<ReturnType<OrdersService["loadCartItems"]>>;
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
    private readonly tokenPayments: TokenPaymentService,
    private readonly gateways: PaymentGatewayRegistry,
    private readonly promotions: PromotionPricingService,
    private readonly pricing: PricingService,
    @InjectQueue(Q_AUTOMATION) private readonly shippingQueue: Queue,
    private readonly payments: PaymentsService,
    private readonly ledger: WalletLedgerService,
  ) {}

  /** Fire-and-forget: shipping automation must never block or fail order creation. */
  private initiateShipping(orderId: string) {
    this.shippingQueue.add({ orderId, stage: "START" }, { jobId: `start-${orderId}`, removeOnComplete: true, removeOnFail: 50, attempts: 1 }).catch((e: Error) => this.logger.error(`could not enqueue shipping for ${orderId}: ${e.message}`));
  }

  // ── create ──────────────────────────────────────────────────────────────

  async create(user: AuthUser | undefined, ref: CartRef, dto: CreateOrderDto, anonymousId?: string, ad?: AdContext) {
    const customerId = user?.type === "customer" ? user.id : undefined;
    if (!customerId && !dto.guestEmail) throw new BadRequestException("guestEmail is required for guest checkout");
    if (!!dto.shippingAddressId === !!dto.shippingAddress) throw new BadRequestException("Provide exactly one of shippingAddressId or shippingAddress");
    if (dto.billingAddressId && dto.billingAddress) throw new BadRequestException("Provide only one of billingAddressId or billingAddress");

    // The caller must own the cart (customer id, or the guest token).
    const cart = await this.cart.findOwned(ref, dto.cartId);
    const items = await this.loadCartItems(cart.id);
    const cartBundles = await this.promotions.loadCartBundles(cart.id);
    if (!items.length && !cartBundles.length) throw new BadRequestException("Your cart is empty");

    const shippingAddress = await this.resolveAddress(customerId, dto.shippingAddressId, dto.shippingAddress);
    const billingAddress = dto.billingAddressId || dto.billingAddress ? await this.resolveAddress(customerId, dto.billingAddressId, dto.billingAddress) : shippingAddress;

    const requested = dto.paymentMethod ?? "PREPAID";
    const wantWallet = !!dto.useWallet || requested === "WALLET";
    if (wantWallet && !customerId) throw new BadRequestException({ message: "Log in to use NutroPact Cash", code: "WALLET_LOGIN_REQUIRED" });
    const phone = (shippingAddress as { phone?: string }).phone ?? dto.guestPhone ?? null;
    // Server-side re-pricing: the client's totals are never trusted. Same function as the checkout quote (wallet included).
    const { merch, result } = await this.checkoutPrice(customerId, cart.id, items, cartBundles, {
      address: shippingAddress, method: requested === "WALLET" ? undefined : methodOfOrder(requested), speed: dto.deliverySpeed, phone,
      wallet: wantWallet ? { use: true, maxPaise: dto.walletMaxPaise ?? null } : undefined,
    });
    const { rows, promo, subtotal, discountAmount, couponDiscount, couponId } = merch;
    if (wantWallet && !result.wallet?.usable) throw new ConflictException({ message: result.wallet?.reason ?? "NutroPact Cash is not available", code: "WALLET_UNAVAILABLE" });
    // NutroPact Cash covering everything makes this a WALLET order (no gateway, no COD) whatever was selected.
    if (requested === "WALLET" && result.method !== "WALLET") throw new ConflictException({ message: "Your NutroPact Cash doesn't cover this order — choose how to pay the rest", code: "WALLET_INSUFFICIENT" });
    const method = result.method === "WALLET" ? "WALLET" : requested;
    if (method !== "WALLET") {
      const quoted = result.methods.find((m) => m.code === methodOfOrder(method));
      if (!quoted || !quoted.eligible) throw new ConflictException({ message: quoted?.reason ?? "This payment method is not available", code: "PAYMENT_METHOD_UNAVAILABLE", method });
    }
    const b = result.breakdown!;
    const walletOrder = method === "WALLET";
    if (b.totalPaise <= 0) throw new BadRequestException("Order total must be greater than zero"); // TODO: zero-value (100% discount) orders
    const shippingAmount = toRupees(b.deliveryPaise);
    const taxAmount = toRupees(b.taxPaise);
    const totalAmount = toRupees(b.totalPaise);
    const token = method === "PARTIAL_COD" ? await this.verifyToken(dto, cart.id, customerId, b.advancePaise) : null;
    const tokenAmount = token?.tokenAmount ?? 0;

    const order = await this.prisma.$transaction(
      async (tx) => {
        const orderNumber = await this.nextOrderNumber(tx);
        const created = await tx.order.create({
          data: {
            orderNumber, customerId: customerId ?? null,
            guestEmail: customerId ? null : dto.guestEmail, guestPhone: customerId ? null : dto.guestPhone,
            subtotal, discountAmount, shippingAmount, taxAmount, totalAmount, currency: "INR", paymentMethod: method,
            codFeePaise: b.codFeePaise, prepaidDiscountPaise: b.prepaidDiscountPaise,
            walletPaise: b.walletPaise, walletCashPaise: b.walletCashPaise, walletPromoPaise: b.walletPromoPaise,
            advanceAmountPaise: method === "PARTIAL_COD" ? b.advancePaise ?? 0 : 0, codAmountPaise: b.dueOnDeliveryPaise,
            deliverySpeed: result.delivery.speed,
            pricing: toJson({ ...b, delivery: result.delivery, zoneId: result.delivery.zoneId, pricedAt: new Date().toISOString() }),
            utmSource: dto.utm?.source?.trim() || null, utmMedium: dto.utm?.medium?.trim() || null, utmCampaign: dto.utm?.campaign?.trim() || null,
            utmContent: dto.utm?.content?.trim() || null, utmTerm: dto.utm?.term?.trim() || null,
            ...(method === "PARTIAL_COD" ? { status: OrderStatus.CONFIRMED, paymentStatus: PaymentStatus.PARTIALLY_PAID } : {}), // token verified → confirmed immediately (balance is collected on delivery)
            ...(walletOrder ? { status: OrderStatus.CONFIRMED, paymentStatus: PaymentStatus.PAID } : {}), // paid in full from NutroPact Cash (debited below, same transaction)
            // Remembered (only when the visitor consented, i.e. the header was sent) so ad attribution can find clicks for guest orders too.
            ...(anonymousId || ad || promo.applied.length ? { metadata: toJson({ ...(anonymousId ? { anonymousId } : {}), ...(ad ? { adContext: ad } : {}), ...(promo.applied.length ? { promotions: { flashSale: promo.flashDiscount, bogo: promo.bogoDiscount, bundle: promo.bundleSavings, auto: promo.autoDiscount, coupon: couponDiscount, applied: promo.applied } } : {}) }) } : {}), // adContext only exists for buyers who consented to ad tracking (the storefront sends X-Ad-Cookies only then)
            notes: dto.notes, shippingAddress: toJson(shippingAddress), billingAddress: toJson(billingAddress),
            items: {
              create: rows.map((r) => ({
                productId: r.productId, variantId: r.variantId, sku: r.sku, name: r.name, imageUrl: r.imageUrl,
                price: r.price, quantity: r.quantity, discountAmount: r.discount, totalAmount: money(r.price * r.quantity - r.discount),
                metadata: toJson(r.metadata),
              })),
            },
            statusHistory: { create: [
              { fromStatus: null, toStatus: OrderStatus.PENDING, note: "Order placed", createdBy: customerId ?? "guest" },
              ...(method === "PARTIAL_COD" ? [{ fromStatus: OrderStatus.PENDING, toStatus: OrderStatus.CONFIRMED, note: `Token payment of ₹${tokenAmount} verified; balance due on delivery`, createdBy: "payment" }] : []),
              ...(walletOrder ? [{ fromStatus: OrderStatus.PENDING, toStatus: OrderStatus.CONFIRMED, note: `Paid ₹${toRupees(b.walletPaise)} with NutroPact Cash`, createdBy: "payment" }] : []),
            ] },
            // Payment rows carry only what is NOT paid from NutroPact Cash: the online amount, or the cash the courier collects.
            ...(walletOrder ? {} : { payments: { create: method === "PARTIAL_COD"
              ? { provider: this.gateways.providerOf(token!.gateway), amount: tokenAmount, currency: "INR", status: PaymentTransactionStatus.CAPTURED, providerOrderId: token!.gatewayOrderId, providerPaymentId: token!.gatewayPaymentId, capturedAt: new Date() }
              : method === "COD" ? { provider: PaymentProvider.MANUAL, amount: toRupees(b.dueOnDeliveryPaise), currency: "INR", status: PaymentTransactionStatus.PENDING }
              : { provider: PaymentProvider.RAZORPAY, amount: toRupees(b.payNowPaise), currency: "INR", status: PaymentTransactionStatus.PENDING } } }),
            ...(method === "PARTIAL_COD" ? { partialCodPayment: { create: { tokenAmount, remainingAmount: toRupees(b.dueOnDeliveryPaise), razorpayOrderId: token!.gatewayOrderId, razorpayPaymentId: token!.gatewayPaymentId, status: "PAID", paidAt: new Date() } } } : {}),
          },
          include: { payments: true },
        });
        // Wallet money is taken in the same transaction: if the balance moved since the quote, the whole order rolls back (409).
        if (b.walletPaise > 0) await this.ledger.debitForOrder(tx, { customerId: customerId!, orderId: created.id, orderNumber, cashPaise: b.walletCashPaise, promoPaise: b.walletPromoPaise });

        // Lock-ordered reservation (sorted by variant) so concurrent checkouts can't deadlock.
        const perVariant = new Map<string, number>(); // a variant can appear as a line AND inside a bundle
        for (const r of rows) perVariant.set(r.variantId, (perVariant.get(r.variantId) ?? 0) + r.quantity);
        for (const [variantId, qty] of [...perVariant].sort((a, b) => a[0].localeCompare(b[0]))) {
          await this.inventory.reserveStock(variantId, qty, created.id, tx);
          if (method === "PARTIAL_COD" || walletOrder) await this.inventory.commitReservation(variantId, qty, tx);
        }
        if (couponId) await this.coupons.recordUsage(tx, { couponId, orderId: created.id, customerId, discountAmount: couponDiscount });
        await this.cart.deleteCart(cart.id, tx);
        return created;
      },
      { timeout: 20_000, maxWait: 10_000 },
    );

    if (customerId) {
      void this.cache.del(customer360Key(customerId));
      this.identity.linkInBackground(anonymousId, customerId, "checkout");
    }
    if (method === "PARTIAL_COD" || walletOrder) { // confirmed order: same side effects as a captured payment, then shipping
      this.attribution.attributeInBackground(order.id); this.integrations.onOrderConfirmedInBackground(order.id); this.automation.fireOrderPlaced(order.id); this.recommendations.markConvertedInBackground(order.id);
    }
    if (method !== "PREPAID") this.initiateShipping(order.id); // prepaid starts after the payment is verified (PaymentsService.markPaid)
    const payment = order.payments[0];
    return {
      orderId: order.id, orderNumber: order.orderNumber, totalAmount: order.totalAmount, currency: order.currency,
      paymentDetails: { paymentId: payment?.id, provider: payment?.provider, amount: payment?.amount, currency: payment?.currency, status: payment?.status, nextStep: method === "PREPAID" ? "POST /api/v1/payments/create-order" : method === "COD" ? "Awaiting WhatsApp confirmation" : walletOrder ? "None — paid with NutroPact Cash" : "None — token payment verified" }, paymentMethod: method,
      walletPaise: b.walletPaise, payNowPaise: b.payNowPaise, dueOnDeliveryPaise: b.dueOnDeliveryPaise,
    };
  }

  /**
   * Prices a cart from CURRENT variant prices (never the client), using the same engine as the cart summary:
   * flash sale → BOGO → bundles → auto-discounts → coupon (on the post-promotion amount) → shipping.
   * `rows` are the order lines: `price` is the ORIGINAL unit price and `discount` all promo + coupon money on that row, so refunds are exact.
   */
  private async priceCart(customerId: string | undefined, cartId: string, items: CartItemsForPricing, cartBundles: LoadedCartBundle[]) {
    for (const i of items) {
      if (!i.variant.isActive || !i.variant.product.isActive) throw new ConflictException({ message: `"${i.variant.product.name}" is no longer available`, code: "ITEM_UNAVAILABLE", itemId: i.id });
    }
    for (const b of cartBundles) {
      if (!b.sellable) throw new ConflictException({ message: `The bundle "${b.bundle.name}" is no longer available`, code: "ITEM_UNAVAILABLE", itemId: b.id });
    }
    const promo = await this.promotions.price({
      lines: items.map((i) => ({ key: i.id, productId: i.productId, variantId: i.variantId, unitPrice: Number(i.variant.price), quantity: i.quantity })),
      bundles: cartBundles, customerId,
    });
    const pricedByKey = new Map(promo.lines.map((l) => [l.key, l]));

    type Row = { productId: string; variantId: string; sku: string; name: string; imageUrl: string | null; price: number; quantity: number; promoDiscount: number; discount: number; net: number; metadata: Record<string, unknown> };
    const rows: Row[] = [];
    for (const i of items) {
      const p = pricedByKey.get(i.id)!;
      const unit = Number(i.variant.price);
      const promoDiscount = money(p.flashDiscount + p.bogoDiscount + p.autoDiscount);
      rows.push({
        productId: i.productId, variantId: i.variantId, sku: i.variant.sku, name: `${i.variant.product.name} — ${i.variant.name}`,
        imageUrl: i.variant.images[0]?.url ?? i.product.images[0]?.url ?? null, price: unit, quantity: i.quantity, promoDiscount, discount: 0, net: p.netTotal,
        metadata: { promo: { flashSale: p.flashSale ?? null, flashDiscount: p.flashDiscount, bogoDiscount: p.bogoDiscount, bogoRewards: p.bogoRewards, autoDiscount: p.autoDiscount } },
      });
    }
    for (const pb of promo.bundles) {
      const cb = cartBundles.find((b) => b.bundle.id === pb.id)!;
      for (const pi of pb.items) {
        const bi = cb.bundle.items.find((x) => x.variantId === pi.variantId)!;
        rows.push({
          productId: pi.productId, variantId: pi.variantId, sku: bi.variant.sku, name: `${bi.variant.product.name} — ${bi.variant.name}`,
          imageUrl: bi.variant.images[0]?.url ?? null, price: pi.unitPrice, quantity: pi.quantity, promoDiscount: money(pi.mrpTotal - pi.netTotal), discount: 0, net: pi.netTotal,
          metadata: { promo: { bundle: { id: pb.id, name: pb.name, quantity: pb.quantity }, bundleSaving: pi.bundleSaving, autoDiscount: pi.autoDiscount } },
        });
      }
    }

    let couponDiscount = 0;
    let freeShipping = false;
    let couponId: string | undefined;
    const code = await this.cart.appliedCode(cartId);
    if (code) {
      const res = await this.coupons.evaluate(code, { orderAmount: promo.net, customerId, lines: PromotionPricingService.couponLines(promo) });
      if (!res.valid) throw new ConflictException({ message: res.message, code: "COUPON_INVALID" });
      couponDiscount = res.discountAmount;
      freeShipping = res.freeShipping;
      couponId = res.couponId;
    }
    // The coupon is spread over rows by their post-promotion value (exact to the paisa), on top of each row's promo discount.
    const share = couponDiscount > 0 ? allocate(couponDiscount, rows.map((r) => r.net)) : rows.map(() => 0);
    rows.forEach((r, idx) => { r.discount = money(r.promoDiscount + (share[idx] ?? 0)); });

    const subtotal = promo.gross;
    const discountAmount = money(promo.flashDiscount + promo.bogoDiscount + promo.bundleSavings + promo.autoDiscount + couponDiscount);
    return { rows, promo, subtotal, discountAmount, couponDiscount, freeShipping, couponId };
  }

  /**
   * Merchandise (promotions + coupon, above) then delivery / COD fee / prepaid discount / tax / payable-now via PricingService —
   * the single source of truth used by the quote, order creation and the partial-COD advance.
   */
  private async checkoutPrice(customerId: string | undefined, cartId: string, items: CartItemsForPricing, cartBundles: LoadedCartBundle[], ctx: { address?: Partial<AddressDto> | null; method?: MethodCode; speed?: DeliverySpeed; phone?: string | null; wallet?: { use: boolean; maxPaise?: number | null } }) {
    const merch = await this.priceCart(customerId, cartId, items, cartBundles);
    const result = await this.pricing.calculate({
      merch: { subtotal: merch.subtotal, discount: merch.discountAmount, freeShipping: merch.freeShipping, lines: merch.rows.map((r) => ({ productId: r.productId, variantId: r.variantId, quantity: r.quantity })) },
      address: ctx.address ? { pincode: ctx.address.pincode ?? null, state: ctx.address.state ?? null } : null,
      customerId, phone: ctx.phone ?? null, method: ctx.method, speed: ctx.speed, wallet: ctx.wallet,
    });
    return { merch, result };
  }

  /** Checkout quote: every payment method fully priced for this cart + address, so the UI never computes money itself. */
  async quote(user: AuthUser | undefined, ref: CartRef, dto: CheckoutQuoteDto) {
    const customerId = user?.type === "customer" ? user.id : undefined;
    const cart = await this.cart.findOwned(ref, dto.cartId);
    const items = await this.loadCartItems(cart.id);
    const cartBundles = await this.promotions.loadCartBundles(cart.id);
    if (!items.length && !cartBundles.length) throw new BadRequestException("Your cart is empty");
    const address = dto.shippingAddressId ? await this.resolveAddress(customerId, dto.shippingAddressId, undefined)
      : dto.shippingAddress ? dto.shippingAddress : dto.pincode ? { pincode: dto.pincode, state: dto.state } : null;
    const phone = (address as { phone?: string } | null)?.phone ?? dto.phone ?? null;
    const { merch, result } = await this.checkoutPrice(customerId, cart.id, items, cartBundles, { address, method: dto.paymentMethod ? methodOfOrder(dto.paymentMethod) : undefined, speed: dto.deliverySpeed, phone, wallet: dto.useWallet && customerId ? { use: true, maxPaise: dto.walletMaxPaise ?? null } : undefined });
    return { ...result, subtotalPaise: toPaise(merch.subtotal), discountPaise: toPaise(merch.discountAmount), freeShippingCoupon: merch.freeShipping };
  }

  private async loadCartItems(cartId: string) {
    return this.prisma.cartItem.findMany({
      where: { cartId }, orderBy: { addedAt: "asc" },
      include: { variant: { include: { product: { select: { id: true, name: true, isActive: true } }, images: { orderBy: { sortOrder: "asc" }, take: 1 } } }, product: { select: { images: { orderBy: { sortOrder: "asc" }, take: 1 } } } },
    });
  }

  // ── partial COD token order ─────────────────────────────────────────────

  /** Opens a payment for the TOKEN amount only, on the ACTIVE gateway. The amount is computed server-side; the client's `amount` must match. */
  async createTokenOrder(user: AuthUser | undefined, ref: CartRef, dto: CreateTokenOrderDto, origin?: string) {
    const customerId = user?.type === "customer" ? user.id : undefined;
    const cart = await this.cart.findOwned(ref, dto.cartId);
    const items = await this.loadCartItems(cart.id);
    const cartBundles = await this.promotions.loadCartBundles(cart.id);
    if (!items.length && !cartBundles.length) throw new BadRequestException("Your cart is empty");
    // Price with the delivery address when given, so the advance matches the order that will be placed (zone charges, COD rules).
    const address = dto.shippingAddressId || dto.shippingAddress ? await this.resolveAddress(customerId, dto.shippingAddressId, dto.shippingAddress) : null;
    const { result } = await this.checkoutPrice(customerId, cart.id, items, cartBundles, { address, method: "PARTIAL_COD", speed: dto.deliverySpeed, phone: (address as { phone?: string } | null)?.phone ?? dto.phone ?? null, wallet: dto.useWallet && customerId ? { use: true, maxPaise: dto.walletMaxPaise ?? null } : undefined });
    const quoted = result.methods.find((m) => m.code === "PARTIAL_COD");
    if (!quoted?.eligible || result.breakdown?.advancePaise == null) throw new ConflictException({ message: quoted?.reason ?? "Partial COD is not available", code: "PAYMENT_METHOD_UNAVAILABLE" });
    const advancePaise = result.breakdown.advancePaise;
    if (advancePaise !== toPaise(dto.amount)) throw new ConflictException({ message: "The advance amount has changed — please refresh checkout", code: "TOKEN_MISMATCH", expected: toRupees(advancePaise) });
    const cfg = { amount: toRupees(advancePaise) };
    const totalAmount = toRupees(result.breakdown.totalPaise - result.breakdown.walletPaise); // what is left after NutroPact Cash
    const customer = customerId ? await this.prisma.customer.findUnique({ where: { id: customerId }, select: { firstName: true, lastName: true, email: true, phone: true } }) : null;
    const base = (process.env.API_PUBLIC_URL || origin || "").replace(/\/+$/, "");
    return this.tokenPayments.create({
      pendingRef: dto.orderId, tokenAmount: cfg.amount, totalAmount, cartId: cart.id, owner: customerId ?? `guest:${cart.id}`,
      contact: { name: customer ? `${customer.firstName} ${customer.lastName}`.trim() : dto.name, email: customer?.email ?? dto.email, phone: customer?.phone ?? dto.phone },
      apiBase: base,
    });
  }

  /** Verifies the token payment (gateway-verified record + server-side binding) before any order exists. Throws on any mismatch. */
  private async verifyToken(dto: CreateOrderDto, cartId: string, customerId: string | undefined, advancePaise: number | null) {
    if (!dto.tokenAmount || !dto.tokenOrderId) throw new BadRequestException("PARTIAL_COD requires tokenAmount and tokenOrderId (and, for Razorpay, tokenPaymentId + tokenSignature)");
    const { binding, paid } = await this.tokenPayments.confirm(dto.tokenOrderId, { paymentId: dto.tokenPaymentId, signature: dto.tokenSignature });
    if (binding.cartId !== cartId || binding.owner !== (customerId ?? `guest:${cartId}`)) throw new BadRequestException({ message: "Token payment does not belong to this cart", code: "TOKEN_NOT_BOUND" });
    const paidPaise = toPaise(binding.tokenAmount);
    if (advancePaise === null || paidPaise !== toPaise(dto.tokenAmount) || paidPaise !== advancePaise) {
      // Money was taken for an amount that no longer matches the cart — staff must refund/resolve.
      this.logger.warn(`Token payment ${paid.gatewayPaymentId} does not match the current cart total — refund required`);
      throw new ConflictException({ message: "Your cart changed after the token payment. Contact support for a refund or retry checkout.", code: "TOKEN_MISMATCH" });
    }
    // (PartialCodPayment.razorpay* columns hold the gateway's order / payment ids whatever the gateway — legacy names.)
    if (await this.prisma.partialCodPayment.findFirst({ where: { OR: [{ razorpayPaymentId: paid.gatewayPaymentId }, { razorpayOrderId: dto.tokenOrderId }] }, select: { id: true } })) throw new ConflictException("This token payment was already used for an order");
    return { tokenAmount: binding.tokenAmount, gateway: binding.gateway, gatewayOrderId: dto.tokenOrderId, gatewayPaymentId: paid.gatewayPaymentId, method: paid.method };
  }

  /** COD order confirmed (customer WhatsApp YES or staff): PENDING → CONFIRMED and the reservation becomes a real deduction. */
  async confirmCodOrder(orderId: string, actor: string) {
    let confirmed = false;
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.order.updateMany({ where: { id: orderId, status: OrderStatus.PENDING, paymentMethod: "COD" }, data: { status: OrderStatus.CONFIRMED } });
      if (n.count === 0) return;
      confirmed = true;
      for (const it of await tx.orderItem.findMany({ where: { orderId } })) await this.inventory.commitReservation(it.variantId, it.quantity, tx);
      await tx.orderStatusHistory.create({ data: { orderId, fromStatus: OrderStatus.PENDING, toStatus: OrderStatus.CONFIRMED, note: "COD order confirmed", createdBy: actor } });
    });
    if (confirmed) { this.attribution.attributeInBackground(orderId); this.integrations.onOrderConfirmedInBackground(orderId); this.automation.fireOrderPlaced(orderId); this.recommendations.markConvertedInBackground(orderId); }
    return confirmed;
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
  async cancel(orderId: string, actor: Actor, note: string, opts: { onlyUnpaid?: boolean } = {}) {
    let walletBack = 0;
    let customerId: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
      // onlyUnpaid (the abandoned-order job): a payment that landed since the job looked must win, so a paid order is never cancelled.
      const claimed = await tx.order.updateMany({ where: { id: orderId, status: { in: [OrderStatus.PENDING, OrderStatus.CONFIRMED] }, ...(opts.onlyUnpaid ? { paymentStatus: PaymentStatus.PENDING } : {}) }, data: { status: OrderStatus.CANCELLED } });
      if (claimed.count === 0) {
        const exists = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
        if (!exists) throw new NotFoundException("Order not found");
        throw new ConflictException(`Orders in status ${exists.status} cannot be cancelled`);
      }
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
      const wasPaid = order.paymentStatus === PaymentStatus.PAID;
      customerId = order.customerId;
      // Stock was committed (deducted) for paid orders, and for COD / partial-COD orders once they were confirmed.
      const committed = wasPaid || (before?.status === OrderStatus.CONFIRMED && order.paymentMethod !== "PREPAID");
      // Partial-COD advance on cancel: refund (flag for admin) or keep, per Payments & Delivery → Partial COD → refund policy.
      const tokenPaid = order.paymentMethod === "PARTIAL_COD" && (await loadPartialConfig(tx)).refundAdvanceOnCancel === "REFUND";
      for (const it of order.items) {
        if (committed) await this.inventory.restock(it.variantId, it.quantity, tx);
        else await this.inventory.releaseStock(it.variantId, it.quantity, tx);
      }
      await this.coupons.releaseUsage(tx, orderId);
      await tx.payment.updateMany({ where: { orderId, status: PaymentTransactionStatus.PENDING }, data: { status: PaymentTransactionStatus.FAILED, failureReason: "Order cancelled" } });
      const history = await tx.orderStatusHistory.create({ data: { orderId, fromStatus: before?.status ?? null, toStatus: OrderStatus.CANCELLED, note, createdBy: actor.id ?? actor.type } });
      // Money back: NutroPact Cash always returns to the wallet; online-paid money goes to the wallet when Admin → Wallet says so,
      // otherwise the order is flagged for a gateway refund (as before). Same transaction, idempotent keys refund:<orderId>:<n>.
      const settled = await this.payments.settleOrderRefund(orderId, { tx, reason: note, actor: actor.id ?? actor.type, refundOnline: wasPaid || tokenPaid, onlineCapPaise: order.paymentMethod === "PARTIAL_COD" ? order.advanceAmountPaise : undefined });
      if (settled.onlineRefundRequiredPaise > 0) {
        await tx.$executeRaw`UPDATE "Order" SET "metadata" = jsonb_set(COALESCE("metadata", '{}'::jsonb), '{refundRequired}', 'true'::jsonb) WHERE "id" = ${orderId}`;
        await tx.orderStatusHistory.update({ where: { id: history.id }, data: { note: `${note} — refund required` } });
      }
      walletBack = settled.walletReturnedPaise + settled.onlineToWalletPaise;
    }, { timeout: 20_000, maxWait: 10_000 });
    if (walletBack > 0 && customerId) void this.cache.del(customer360Key(customerId));
    // Best effort: cancel any courier booking (runs in the shipping queue; never blocks the cancellation).
    this.shippingQueue.add({ orderId, stage: "CANCEL_SHIPMENT" }, { removeOnComplete: true, removeOnFail: 50, attempts: 1 }).catch((e: Error) => this.logger.warn(`could not enqueue shipment cancel for ${orderId}: ${e.message}`));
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
  private async resolveAddress(customerId: string | undefined, id?: string, inline?: AddressDto) {
    if (inline) return { ...inline, country: inline.country ?? "IN" };
    if (!customerId) throw new ForbiddenException("Saved addresses require a logged-in customer; send the address inline");
    const a = await this.prisma.customerAddress.findFirst({ where: { id, customerId } });
    if (!a) throw new NotFoundException("Address not found");
    return { firstName: a.firstName, lastName: a.lastName, addressLine1: a.addressLine1, addressLine2: a.addressLine2 ?? undefined, city: a.city, state: a.state, pincode: a.pincode, country: a.country, phone: a.phone };
  }
}
