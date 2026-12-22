import { TriggerService } from "../automation/trigger.service";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Cart, Prisma, PrismaClient } from "@nutropact/database";
import { randomUUID } from "node:crypto";
import type { AuthUser } from "../../common/types/auth-user";
import { CouponsService } from "../coupons/coupons.service";
import { InventoryService } from "../inventory/inventory.service";
import { type LoadedCartBundle, PromotionPricingService } from "../promotions/pricing/pricing.service";
import { PricingService } from "../checkout/pricing.service";
import type { AddCartItemDto } from "./dto/cart.dto";
import { MAX_LINE_QTY } from "./dto/cart.dto";

const CART_TTL_DAYS = 30;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const couponKey = (cartId: string) => `cart-coupon:${cartId}`;
const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const freshExpiry = () => new Date(Date.now() + CART_TTL_DAYS * 86_400_000);

export interface CartRef {
  customerId?: string;
  guestToken?: string;
}

const ITEM_INCLUDE = {
  variant: {
    include: {
      product: { select: { id: true, name: true, slug: true, isActive: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true, altText: true } } } },
      images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true, altText: true } },
    },
  },
} satisfies Prisma.CartItemInclude;

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly inventory: InventoryService,
    private readonly coupons: CouponsService,
    private readonly automation: TriggerService,
    private readonly promotions: PromotionPricingService,
    private readonly pricing: PricingService,
  ) {}

  /** Customer token wins; otherwise a well-formed X-Guest-Token. Admin tokens are treated as guests. */
  static refFrom(user: AuthUser | undefined, guestHeader?: string): CartRef {
    if (user?.type === "customer") return { customerId: user.id };
    return { guestToken: guestHeader && UUID_RE.test(guestHeader) ? guestHeader.toLowerCase() : undefined };
  }

  // ── public API ──────────────────────────────────────────────────────────

  async get(ref: CartRef) {
    const cart = await this.findCart(ref);
    return cart ? this.summary(cart) : this.emptySummary();
  }

  async addItem(ref: CartRef, dto: AddCartItemDto) {
    const variant = await this.prisma.productVariant.findUnique({ where: { id: dto.variantId }, include: { product: { select: { isActive: true } } } });
    if (!variant || !variant.isActive || !variant.product.isActive) throw new NotFoundException("Product variant is not available");

    const cart = await this.findOrCreate(ref);
    const existing = await this.prisma.cartItem.findUnique({ where: { cartId_variantId: { cartId: cart.id, variantId: variant.id } } });
    const wanted = Math.min((existing?.quantity ?? 0) + dto.quantity, MAX_LINE_QTY);
    await this.assertStock(variant.id, wanted, existing?.id ?? variant.id);

    if (existing) {
      await this.prisma.cartItem.update({ where: { id: existing.id }, data: { quantity: wanted } });
    } else {
      await this.prisma.cartItem.create({ data: { cartId: cart.id, productId: variant.productId, variantId: variant.id, quantity: wanted, priceAtAdd: variant.price } });
    }
    this.automation.onCartItemAdded(ref.customerId); // queues an abandoned-cart check; never blocks or throws
    return this.touchAndSummarise(cart.id);
  }

  async updateItem(ref: CartRef, itemId: string, quantity: number) {
    const { cart, item } = await this.ownedItem(ref, itemId);
    await this.assertStock(item.variantId, quantity, item.id);
    await this.prisma.cartItem.update({ where: { id: item.id }, data: { quantity } });
    return this.touchAndSummarise(cart.id);
  }

  async removeItem(ref: CartRef, itemId: string) {
    const { cart, item } = await this.ownedItem(ref, itemId);
    await this.prisma.cartItem.delete({ where: { id: item.id } });
    return this.touchAndSummarise(cart.id);
  }

  async clear(ref: CartRef) {
    const cart = await this.findCart(ref);
    if (!cart) return this.emptySummary();
    await this.prisma.$transaction([
      this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } }),
      this.prisma.cartBundle.deleteMany({ where: { cartId: cart.id } }),
      this.prisma.settings.deleteMany({ where: { key: couponKey(cart.id) } }),
    ]);
    return this.touchAndSummarise(cart.id);
  }

  async applyCoupon(ref: CartRef, customerId: string | undefined, code: string) {
    const cart = await this.findCart(ref);
    if (!cart) throw new BadRequestException("Your cart is empty");
    const { promo } = await this.promoBasis(cart);
    if (!promo.lines.length && !promo.bundles.length) throw new BadRequestException("Your cart is empty");
    // The coupon applies to the amount AFTER flash sale / BOGO / bundle / auto-discount pricing.
    const result = await this.coupons.evaluate(code, { orderAmount: promo.net, customerId, lines: PromotionPricingService.couponLines(promo) });
    if (!result.valid) throw new BadRequestException({ message: result.message, code: "COUPON_INVALID" });
    await this.prisma.settings.upsert({ where: { key: couponKey(cart.id) }, create: { key: couponKey(cart.id), value: code }, update: { value: code } });
    return this.touchAndSummarise(cart.id);
  }

  async removeCoupon(ref: CartRef) {
    const cart = await this.findCart(ref);
    if (!cart) return this.emptySummary();
    await this.prisma.settings.deleteMany({ where: { key: couponKey(cart.id) } });
    return this.touchAndSummarise(cart.id);
  }

  /**
   * Merges a GUEST cart into the logged-in customer's cart. Only carts (not accounts) are merged,
   * and only the holder of the guest token can do it.
   */
  async merge(customer: AuthUser, guestToken: string) {
    if (customer.type !== "customer") throw new ForbiddenException("Customer account required");
    const guestCart = await this.prisma.cart.findFirst({ where: { guestToken: guestToken.toLowerCase(), customerId: null }, include: { items: true } });
    const target = await this.findOrCreate({ customerId: customer.id });
    if (!guestCart) return this.touchAndSummarise(target.id);

    await this.prisma.$transaction(async (tx) => {
      for (const gi of guestCart.items) {
        const variant = await tx.productVariant.findUnique({ where: { id: gi.variantId }, include: { product: { select: { isActive: true } } } });
        if (!variant?.isActive || !variant.product.isActive) continue;
        const mine = await tx.cartItem.findUnique({ where: { cartId_variantId: { cartId: target.id, variantId: gi.variantId } } });
        const available = await this.inventory.getAvailable(gi.variantId, tx);
        const qty = Math.min((mine?.quantity ?? 0) + gi.quantity, MAX_LINE_QTY, available); // never exceed stock; never fail the merge
        if (qty <= 0) continue;
        if (mine) await tx.cartItem.update({ where: { id: mine.id }, data: { quantity: qty } });
        else await tx.cartItem.create({ data: { cartId: target.id, productId: gi.productId, variantId: gi.variantId, quantity: qty, priceAtAdd: variant.price } });
      }
      for (const gb of await tx.cartBundle.findMany({ where: { cartId: guestCart.id } })) {
        const mine = await tx.cartBundle.findUnique({ where: { cartId_bundleId: { cartId: target.id, bundleId: gb.bundleId } } });
        const qty = Math.min((mine?.quantity ?? 0) + gb.quantity, MAX_LINE_QTY);
        if (mine) await tx.cartBundle.update({ where: { id: mine.id }, data: { quantity: qty } });
        else await tx.cartBundle.create({ data: { cartId: target.id, bundleId: gb.bundleId, quantity: qty } });
      }
      const guestCoupon = await tx.settings.findUnique({ where: { key: couponKey(guestCart.id) } });
      const hasCoupon = await tx.settings.findUnique({ where: { key: couponKey(target.id) } });
      if (guestCoupon && !hasCoupon) await tx.settings.create({ data: { key: couponKey(target.id), value: guestCoupon.value } });
      await tx.settings.deleteMany({ where: { key: couponKey(guestCart.id) } });
      await tx.cart.delete({ where: { id: guestCart.id } });
    });
    return this.touchAndSummarise(target.id);
  }

  // ── bundles ─────────────────────────────────────────────────────────────

  async addBundle(ref: CartRef, bundleId: string, quantity: number) {
    const bundle = await this.prisma.bundle.findUnique({ where: { id: bundleId }, include: { items: { include: { variant: { include: { product: { select: { isActive: true } } } } } } } });
    const now = new Date();
    const live = bundle && bundle.isActive && (!bundle.startsAt || bundle.startsAt <= now) && (!bundle.endsAt || bundle.endsAt >= now) && bundle.items.length > 0 && bundle.items.every((i) => i.variant.isActive && i.variant.product.isActive);
    if (!bundle || !live) throw new NotFoundException("This bundle is not available");

    const cart = await this.findOrCreate(ref);
    const existing = await this.prisma.cartBundle.findUnique({ where: { cartId_bundleId: { cartId: cart.id, bundleId } } });
    const wanted = Math.min((existing?.quantity ?? 0) + quantity, MAX_LINE_QTY);
    await this.assertBundleStock(bundle.items, wanted, existing?.id ?? bundleId);
    if (existing) await this.prisma.cartBundle.update({ where: { id: existing.id }, data: { quantity: wanted } });
    else await this.prisma.cartBundle.create({ data: { cartId: cart.id, bundleId, quantity: wanted } });
    this.automation.onCartItemAdded(ref.customerId);
    return this.touchAndSummarise(cart.id);
  }

  async updateBundle(ref: CartRef, lineId: string, quantity: number) {
    const { cart, line } = await this.ownedBundle(ref, lineId);
    const items = await this.prisma.bundleItem.findMany({ where: { bundleId: line.bundleId } });
    await this.assertBundleStock(items, quantity, line.id);
    await this.prisma.cartBundle.update({ where: { id: line.id }, data: { quantity } });
    return this.touchAndSummarise(cart.id);
  }

  async removeBundle(ref: CartRef, lineId: string) {
    const { cart, line } = await this.ownedBundle(ref, lineId);
    await this.prisma.cartBundle.delete({ where: { id: line.id } });
    return this.touchAndSummarise(cart.id);
  }

  private async ownedBundle(ref: CartRef, lineId: string) {
    const cart = await this.findCart(ref);
    const line = cart ? await this.prisma.cartBundle.findFirst({ where: { id: lineId, cartId: cart.id } }) : null;
    if (!cart || !line) throw new NotFoundException("Cart bundle not found");
    return { cart, line };
  }

  private async assertBundleStock(items: { variantId: string; quantity: number }[], bundleQty: number, lineId: string) {
    for (const it of items) await this.assertStock(it.variantId, it.quantity * bundleQty, lineId);
  }

  // ── used by OrdersService ───────────────────────────────────────────────

  /** Cart for `ref`; when `cartId` is given it must be that cart (callers can only ever reach their own). */
  async findOwned(ref: CartRef, cartId?: string): Promise<Cart> {
    const cart = await this.findCart(ref);
    if (!cart || (cartId && cart.id !== cartId)) throw new NotFoundException("Cart not found");
    return cart;
  }

  async appliedCode(cartId: string, db: Prisma.TransactionClient | PrismaClient = this.prisma): Promise<string | null> {
    return (await db.settings.findUnique({ where: { key: couponKey(cartId) } }))?.value ?? null;
  }

  async deleteCart(cartId: string, db: Prisma.TransactionClient | PrismaClient = this.prisma) {
    await db.settings.deleteMany({ where: { key: couponKey(cartId) } });
    await db.cart.deleteMany({ where: { id: cartId } });
  }

  // ── internals ───────────────────────────────────────────────────────────

  private async findCart(ref: CartRef): Promise<Cart | null> {
    if (!ref.customerId && !ref.guestToken) return null;
    const cart = await this.prisma.cart.findFirst({
      where: ref.customerId ? { customerId: ref.customerId } : { guestToken: ref.guestToken, customerId: null },
      orderBy: { updatedAt: "desc" },
    });
    if (cart?.expiresAt && cart.expiresAt < new Date()) {
      await this.deleteCart(cart.id); // expired after 30 days of inactivity
      return null;
    }
    return cart;
  }

  private async findOrCreate(ref: CartRef): Promise<Cart> {
    const found = await this.findCart(ref);
    if (found) return found;
    return this.prisma.cart.create({
      data: ref.customerId ? { customerId: ref.customerId, expiresAt: freshExpiry() } : { guestToken: ref.guestToken ?? randomUUID(), expiresAt: freshExpiry() },
    });
  }

  private async ownedItem(ref: CartRef, itemId: string) {
    const cart = await this.findCart(ref);
    const item = cart ? await this.prisma.cartItem.findFirst({ where: { id: itemId, cartId: cart.id } }) : null;
    if (!cart || !item) throw new NotFoundException("Cart item not found");
    return { cart, item };
  }

  /** Throws a descriptive 409 (with itemId) — callers surface it; nothing else is blocked. */
  private async assertStock(variantId: string, qty: number, itemId: string) {
    let available: number;
    try {
      available = await this.inventory.getAvailable(variantId);
    } catch {
      return; // never block the cart on an inventory read failure; order creation re-checks and reserves
    }
    if (available < qty) {
      throw new ConflictException({
        message: available > 0 ? `Only ${available} unit(s) available` : "This item is out of stock",
        code: "INSUFFICIENT_STOCK", itemId, variantId, available, requested: qty,
      });
    }
  }

  private async touchAndSummarise(cartId: string) {
    const cart = await this.prisma.cart.update({ where: { id: cartId }, data: { expiresAt: freshExpiry() } });
    return this.summary(cart);
  }

  /** Loads the cart's sellable lines + bundles and prices them (flash → BOGO → bundles → auto). The coupon is applied by callers on `promo.net`. */
  private async promoBasis(cart: Cart) {
    const items = await this.prisma.cartItem.findMany({ where: { cartId: cart.id }, orderBy: { addedAt: "asc" }, include: { variant: { select: { price: true, isActive: true, product: { select: { isActive: true } } } } } });
    const bundles = await this.promotions.loadCartBundles(cart.id);
    const promo = await this.promotions.price({
      lines: items.filter((i) => i.variant.isActive && i.variant.product.isActive).map((i) => ({ key: i.id, productId: i.productId, variantId: i.variantId, unitPrice: Number(i.variant.price), quantity: i.quantity })),
      bundles: bundles.filter((b) => b.sellable),
      customerId: cart.customerId ?? undefined,
    });
    return { promo, bundles };
  }

  private emptySummary() {
    return {
      delivery: null, id: null, guestToken: null, items: [], bundles: [], itemCount: 0, subtotal: 0, discountAmount: 0, couponDiscount: 0, total: 0, appliedCoupon: null, couponMessage: null, hasUnavailableItems: false,
      promotions: { flashSaleDiscount: 0, bogoDiscount: 0, bundleSavings: 0, autoDiscount: 0, couponDiscount: 0, totalSavings: 0, applied: [] },
    };
  }

  /**
   * Prices are always the CURRENT variant price (server truth); priceAtAdd is exposed for "price changed" UI.
   * `subtotal` = everything at full price (MRP); `discountAmount` = ALL savings (flash + BOGO + bundle + auto + coupon); `total` = subtotal − discountAmount.
   * Per-type amounts are under `promotions` (the cart UI shows them line by line).
   */
  async summary(cart: Cart) {
    const rows = await this.prisma.cartItem.findMany({ where: { cartId: cart.id }, orderBy: { addedAt: "asc" }, include: ITEM_INCLUDE });
    const availability = await Promise.all(rows.map((r) => this.inventory.getAvailable(r.variantId).catch(() => 0)));
    const { promo, bundles: cartBundles } = await this.promoBasis(cart);
    const pricedByKey = new Map(promo.lines.map((l) => [l.key, l]));

    const items = rows.map((r, idx) => {
      const unitPrice = Number(r.variant.price);
      const available = availability[idx] ?? 0;
      const sellable = r.variant.isActive && r.variant.product.isActive;
      const image = r.variant.images[0] ?? r.variant.product.images[0] ?? null;
      const p = pricedByKey.get(r.id);
      const promoDiscount = p ? money(p.flashDiscount + p.bogoDiscount + p.autoDiscount) : 0;
      return {
        id: r.id, productId: r.productId, variantId: r.variantId,
        productName: r.variant.product.name, productSlug: r.variant.product.slug, variantName: r.variant.name, sku: r.variant.sku,
        image, quantity: r.quantity, unitPrice, comparePrice: r.variant.comparePrice ? Number(r.variant.comparePrice) : null,
        priceAtAdd: Number(r.priceAtAdd), priceChanged: Number(r.priceAtAdd) !== unitPrice,
        lineTotal: money(unitPrice * r.quantity), availableQuantity: available,
        unavailable: !sellable, outOfStock: sellable && available < r.quantity,
        // promotions (all 0 / null when none applies)
        flashUnitPrice: p?.flashUnitPrice ?? unitPrice, flashDiscount: p?.flashDiscount ?? 0, flashSale: p?.flashSale ?? null,
        bogoDiscount: p?.bogoDiscount ?? 0, bogoRewards: p?.bogoRewards ?? [], autoDiscount: p?.autoDiscount ?? 0,
        promoDiscount, lineTotalAfterPromos: p ? p.netTotal : money(unitPrice * r.quantity),
      };
    });

    const bundles = await Promise.all(cartBundles.map(async (cb) => {
      const priced = promo.bundles.find((b) => b.id === cb.bundleId);
      const avail = await Promise.all(cb.bundle.items.map((i) => this.inventory.getAvailable(i.variantId).catch(() => 0)));
      const mrp = money(cb.bundle.items.reduce((s, i) => s + Number(i.variant.price) * i.quantity, 0) * cb.quantity);
      const first = cb.bundle.items[0]?.variant;
      return {
        id: cb.id, bundleId: cb.bundleId, name: cb.bundle.name, slug: cb.bundle.slug, quantity: cb.quantity, bundlePrice: Number(cb.bundle.bundlePrice),
        mrpTotal: priced?.mrpTotal ?? mrp, priceTotal: priced?.priceTotal ?? money(Number(cb.bundle.bundlePrice) * cb.quantity), savings: priced?.savings ?? 0,
        autoDiscount: priced?.autoDiscount ?? 0, lineTotalAfterPromos: priced ? money(priced.priceTotal - priced.autoDiscount) : money(Number(cb.bundle.bundlePrice) * cb.quantity),
        image: first?.images[0]?.url ?? null,
        items: cb.bundle.items.map((i) => ({ variantId: i.variantId, productName: i.variant.product.name, variantName: i.variant.name, quantity: i.quantity * cb.quantity, unitPrice: Number(i.variant.price) })),
        unavailable: !cb.sellable, outOfStock: cb.sellable && cb.bundle.items.some((i, k) => (avail[k] ?? 0) < i.quantity * cb.quantity),
      };
    }));

    // coupon: on the post-promotion amount
    let couponDiscount = 0;
    let appliedCoupon: { code: string; name: string; type: string; freeShipping: boolean } | null = null;
    let couponMessage: string | null = null;
    const code = await this.appliedCode(cart.id);
    if (code) {
      const res = await this.coupons.evaluate(code, { orderAmount: promo.net, customerId: cart.customerId ?? undefined, lines: PromotionPricingService.couponLines(promo) });
      if (res.valid && res.coupon) {
        couponDiscount = res.discountAmount;
        appliedCoupon = { code: res.coupon.code, name: res.coupon.name, type: res.coupon.type, freeShipping: res.freeShipping };
      } else {
        couponMessage = res.message; // coupon stopped being valid (expired, min amount no longer met…): drop it
        await this.prisma.settings.deleteMany({ where: { key: couponKey(cart.id) } });
      }
    }

    const promoSavings = money(promo.flashDiscount + promo.bogoDiscount + promo.bundleSavings + promo.autoDiscount);
    const discountAmount = money(promoSavings + couponDiscount);
    // Same delivery rule as checkout (PricingService), so "Add ₹X more for free delivery" can never disagree with the order.
    const delivery = items.length || bundles.length ? await this.pricing.deliveryPreview({
      subtotal: promo.gross, discount: discountAmount, freeShipping: !!appliedCoupon?.freeShipping,
      lines: [
        ...items.filter((i) => !i.unavailable).map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.quantity })),
        ...promo.bundles.flatMap((b) => b.items.map((pi) => ({ productId: pi.productId, variantId: pi.variantId, quantity: pi.quantity }))),
      ],
    }) : null;
    return {
      delivery,
      id: cart.id, guestToken: cart.guestToken, items, bundles,
      itemCount: items.reduce((s, i) => s + i.quantity, 0) + bundles.reduce((s, b) => s + b.quantity, 0),
      subtotal: promo.gross, discountAmount, couponDiscount, total: money(promo.gross - discountAmount),
      appliedCoupon, couponMessage, hasUnavailableItems: items.some((i) => i.unavailable || i.outOfStock) || bundles.some((b) => b.unavailable || b.outOfStock),
      promotions: { flashSaleDiscount: promo.flashDiscount, bogoDiscount: promo.bogoDiscount, bundleSavings: promo.bundleSavings, autoDiscount: promo.autoDiscount, couponDiscount, totalSavings: discountAmount, applied: promo.applied },
    };
  }
}
