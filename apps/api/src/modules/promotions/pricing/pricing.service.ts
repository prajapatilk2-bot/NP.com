import { Injectable } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import { type AutoRule, type BogoRule, type BundleIn, type EngineResult, type FlashRule, type PriceLineIn, priceCart } from "./engine";

type Db = Prisma.TransactionClient | PrismaClient;
const RULE_TTL_MS = 10_000;

const BUNDLE_LOAD = {
  bundle: {
    include: {
      items: {
        include: {
          variant: { include: { product: { select: { id: true, name: true, isActive: true } }, images: { orderBy: { sortOrder: "asc" as const }, take: 1 } } },
        },
      },
    },
  },
} satisfies Prisma.CartBundleInclude;
export type LoadedCartBundle = Prisma.CartBundleGetPayload<{ include: typeof BUNDLE_LOAD }> & { sellable: boolean };

const num = (d: Prisma.Decimal | number | null | undefined) => (d == null ? 0 : Number(d));
const inWindow = (startsAt: Date | null, endsAt: Date | null, now: Date) => (!startsAt || startsAt <= now) && (!endsAt || endsAt >= now);

/** Loads the active promotion rules (short in-process cache — admin writes call `invalidate()`) and runs the pure engine. */
@Injectable()
export class PromotionPricingService {
  private rules?: { at: number; flash: FlashRule[]; bogo: BogoRule[]; auto: AutoRule[] };

  constructor(private readonly prisma: PrismaClient) {}

  invalidate() { this.rules = undefined; }

  async activeRules(now = new Date()) {
    if (this.rules && Date.now() - this.rules.at < RULE_TTL_MS) return this.rules;
    const [flash, bogo, auto] = await Promise.all([
      this.prisma.flashSale.findMany({ where: { isActive: true, deletedAt: null, startsAt: { lte: now }, endsAt: { gte: now } } }),
      this.prisma.bogo.findMany({ where: { isActive: true, deletedAt: null } }),
      this.prisma.autoDiscount.findMany({ where: { isActive: true, deletedAt: null } }),
    ]);
    this.rules = {
      at: Date.now(),
      flash: flash.map((f) => ({ id: f.id, name: f.name, discountType: f.discountType, discountValue: num(f.discountValue), productIds: f.productIds, categoryIds: f.categoryIds })),
      bogo: bogo.filter((b) => inWindow(b.startsAt, b.endsAt, now)).map((b) => ({
        id: b.id, name: b.name, buyProductIds: b.buyProductIds, buyQuantity: b.buyQuantity, getProductIds: b.getProductIds, getQuantity: b.getQuantity,
        getDiscountType: b.getDiscountType, getDiscountValue: num(b.getDiscountValue), maxUsesPerOrder: b.maxUsesPerOrder,
      })),
      auto: auto.filter((a) => inWindow(a.startsAt, a.endsAt, now)).map((a) => ({
        id: a.id, name: a.name, priority: a.priority, stackingMode: a.stackingMode, conditions: a.conditions,
        discountType: a.discountType, discountValue: num(a.discountValue), maximumDiscount: a.maximumDiscount == null ? null : num(a.maximumDiscount),
      })),
    };
    return this.rules;
  }

  /** Bundles in a cart (priced separately from normal lines). A bundle is `sellable` only while it and all its variants are active. */
  async loadCartBundles(cartId: string, db: Db = this.prisma, now = new Date()): Promise<LoadedCartBundle[]> {
    const rows = await db.cartBundle.findMany({ where: { cartId }, orderBy: { addedAt: "asc" }, include: BUNDLE_LOAD });
    return rows.map((r) => ({
      ...r,
      sellable: r.bundle.isActive && inWindow(r.bundle.startsAt, r.bundle.endsAt, now) && r.bundle.items.length > 0 && r.bundle.items.every((i) => i.variant.isActive && i.variant.product.isActive),
    }));
  }

  /** What the coupon engine is given: every line/bundle item with its post-promotion total (restricted coupons see real eligible amounts). */
  static couponLines(promo: EngineResult): { productId: string; total: number }[] {
    return [...promo.lines.map((l) => ({ productId: l.productId, total: l.netTotal })), ...promo.bundles.flatMap((b) => b.items.map((i) => ({ productId: i.productId, total: i.netTotal })))];
  }

  /**
   * Prices lines + bundles. `lines` must be SELLABLE lines at their CURRENT variant price; callers drop unavailable ones first.
   * Pass only sellable bundles (see `loadCartBundles`).
   */
  async price(input: { lines: PriceLineIn[]; bundles: LoadedCartBundle[]; customerId?: string }, db: Db = this.prisma): Promise<EngineResult> {
    const rules = await this.activeRules();
    const bundles: BundleIn[] = input.bundles.map((b) => ({
      id: b.bundle.id, name: b.bundle.name, quantity: b.quantity, bundlePrice: num(b.bundle.bundlePrice),
      items: b.bundle.items.map((i) => ({ variantId: i.variantId, productId: i.variant.productId, unitPrice: num(i.variant.price), quantity: i.quantity })),
    }));
    const productIds = [...new Set([...input.lines.map((l) => l.productId), ...bundles.flatMap((b) => b.items.map((i) => i.productId))])];

    const needCategories = productIds.length > 0 && (rules.flash.some((f) => f.categoryIds.length) || rules.auto.length > 0);
    const categoriesOf = new Map<string, string[]>();
    if (needCategories) {
      for (const m of await db.productCategoryMap.findMany({ where: { productId: { in: productIds } }, select: { productId: true, categoryId: true } })) {
        categoriesOf.set(m.productId, [...(categoriesOf.get(m.productId) ?? []), m.categoryId]);
      }
    }

    // Customer facts are only needed when some auto rule could use them.
    let isFirstOrder = false;
    let customerTags: string[] = [];
    if (input.customerId && rules.auto.length) {
      const usesTags = rules.auto.some((a) => JSON.stringify(a.conditions).includes("CUSTOMER_TAG"));
      const usesFirst = rules.auto.some((a) => JSON.stringify(a.conditions).includes("FIRST_ORDER"));
      if (usesFirst) isFirstOrder = (await db.order.count({ where: { customerId: input.customerId, status: { not: "CANCELLED" } } })) === 0;
      if (usesTags) {
        const [c, segs] = await Promise.all([
          db.customer.findUnique({ where: { id: input.customerId }, select: { rfmSegment: true } }),
          db.customerSegmentMembership.findMany({ where: { customerId: input.customerId, isActive: true, segment: { isActive: true, deletedAt: null } }, select: { segment: { select: { name: true } } } }),
        ]);
        customerTags = [c?.rfmSegment, ...segs.map((s) => s.segment.name)].filter((t): t is string => !!t).map((t) => t.toLowerCase());
      }
    }
    return priceCart({ lines: input.lines, bundles, categoriesOf, flash: rules.flash, bogo: rules.bogo, auto: rules.auto, isFirstOrder, customerTags });
  }
}
