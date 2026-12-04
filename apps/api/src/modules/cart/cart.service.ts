import { TriggerService } from "../automation/trigger.service";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Cart, Prisma, PrismaClient } from "@nutropact/database";
import { randomUUID } from "node:crypto";
import type { AuthUser } from "../../common/types/auth-user";
import { CouponsService } from "../coupons/coupons.service";
import { InventoryService } from "../inventory/inventory.service";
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
      this.prisma.settings.deleteMany({ where: { key: couponKey(cart.id) } }),
    ]);
    return this.touchAndSummarise(cart.id);
  }

  async applyCoupon(ref: CartRef, customerId: string | undefined, code: string) {
    const cart = await this.findCart(ref);
    if (!cart) throw new BadRequestException("Your cart is empty");
    const lines = await this.lines(cart.id);
    if (!lines.length) throw new BadRequestException("Your cart is empty");
    const orderAmount = lines.reduce((s, l) => s + Number(l.total), 0);
    const result = await this.coupons.evaluate(code, { orderAmount, customerId, lines });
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
      const guestCoupon = await tx.settings.findUnique({ where: { key: couponKey(guestCart.id) } });
      const hasCoupon = await tx.settings.findUnique({ where: { key: couponKey(target.id) } });
      if (guestCoupon && !hasCoupon) await tx.settings.create({ data: { key: couponKey(target.id), value: guestCoupon.value } });
      await tx.settings.deleteMany({ where: { key: couponKey(guestCart.id) } });
      await tx.cart.delete({ where: { id: guestCart.id } });
    });
    return this.touchAndSummarise(target.id);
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

  private async lines(cartId: string) {
    const items = await this.prisma.cartItem.findMany({ where: { cartId }, include: { variant: { select: { price: true, isActive: true, product: { select: { isActive: true } } } } } });
    return items
      .filter((i) => i.variant.isActive && i.variant.product.isActive)
      .map((i) => ({ productId: i.productId, total: money(Number(i.variant.price) * i.quantity) }));
  }

  private emptySummary() {
    return { id: null, guestToken: null, items: [], itemCount: 0, subtotal: 0, discountAmount: 0, total: 0, appliedCoupon: null, couponMessage: null, hasUnavailableItems: false };
  }

  /** Prices are always the CURRENT variant price (server truth); priceAtAdd is exposed for "price changed" UI. */
  async summary(cart: Cart) {
    const rows = await this.prisma.cartItem.findMany({ where: { cartId: cart.id }, orderBy: { addedAt: "asc" }, include: ITEM_INCLUDE });
    const availability = await Promise.all(rows.map((r) => this.inventory.getAvailable(r.variantId).catch(() => 0)));

    const items = rows.map((r, idx) => {
      const unitPrice = Number(r.variant.price);
      const available = availability[idx] ?? 0;
      const sellable = r.variant.isActive && r.variant.product.isActive;
      const image = r.variant.images[0] ?? r.variant.product.images[0] ?? null;
      return {
        id: r.id, productId: r.productId, variantId: r.variantId,
        productName: r.variant.product.name, productSlug: r.variant.product.slug, variantName: r.variant.name, sku: r.variant.sku,
        image, quantity: r.quantity, unitPrice, comparePrice: r.variant.comparePrice ? Number(r.variant.comparePrice) : null,
        priceAtAdd: Number(r.priceAtAdd), priceChanged: Number(r.priceAtAdd) !== unitPrice,
        lineTotal: money(unitPrice * r.quantity), availableQuantity: available,
        unavailable: !sellable, outOfStock: sellable && available < r.quantity,
      };
    });

    const sellable = items.filter((i) => !i.unavailable);
    const subtotal = money(sellable.reduce((s, i) => s + i.lineTotal, 0));

    let discountAmount = 0;
    let appliedCoupon: { code: string; name: string; type: string; freeShipping: boolean } | null = null;
    let couponMessage: string | null = null;
    const code = await this.appliedCode(cart.id);
    if (code) {
      const res = await this.coupons.evaluate(code, { orderAmount: subtotal, customerId: cart.customerId ?? undefined, lines: sellable.map((i) => ({ productId: i.productId, total: i.lineTotal })) });
      if (res.valid && res.coupon) {
        discountAmount = res.discountAmount;
        appliedCoupon = { code: res.coupon.code, name: res.coupon.name, type: res.coupon.type, freeShipping: res.freeShipping };
      } else {
        couponMessage = res.message; // coupon stopped being valid (expired, min amount no longer met…): drop it
        await this.prisma.settings.deleteMany({ where: { key: couponKey(cart.id) } });
      }
    }

    return {
      id: cart.id, guestToken: cart.guestToken, items,
      itemCount: items.reduce((s, i) => s + i.quantity, 0),
      subtotal, discountAmount, total: money(subtotal - discountAmount),
      appliedCoupon, couponMessage, hasUnavailableItems: items.some((i) => i.unavailable || i.outOfStock),
    };
  }
}
