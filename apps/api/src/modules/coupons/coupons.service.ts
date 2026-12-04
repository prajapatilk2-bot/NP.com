import { BadRequestException, Injectable } from "@nestjs/common";
import { Coupon, CouponType, Prisma, PrismaClient } from "@nutropact/database";
import { paginated, PaginationDto, skipTake } from "../../common/dto/pagination.dto";
import type { Db } from "../inventory/inventory.service";
import type { CouponQueryDto, CreateCouponDto, UpdateCouponDto, ValidateCouponDto } from "./dto/coupon.dto";

export interface CouponLine {
  productId: string;
  total: Prisma.Decimal | number;
}
export interface CouponEvaluation {
  valid: boolean;
  discountAmount: number;
  message: string;
  freeShipping: boolean;
  coupon?: Pick<Coupon, "id" | "code" | "name" | "type">;
}

const invalid = (message: string): CouponEvaluation => ({ valid: false, discountAmount: 0, message, freeShipping: false });
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

@Injectable()
export class CouponsService {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Evaluates a code. `lines` (when available, e.g. from a cart) allows product/category-restricted
   * coupons to discount only eligible lines; with only `productIds` we can check eligibility but not amounts.
   */
  async evaluate(
    rawCode: string,
    ctx: { orderAmount: number; customerId?: string; productIds?: string[]; lines?: CouponLine[] },
    db: Db = this.prisma,
  ): Promise<CouponEvaluation & { couponId?: string }> {
    const coupon = await db.coupon.findUnique({ where: { code: rawCode.trim().toUpperCase() } });
    if (!coupon || !coupon.isActive) return invalid("Coupon code is not valid");

    const now = new Date();
    if (coupon.startsAt && coupon.startsAt > now) return invalid("Coupon is not active yet");
    if (coupon.endsAt && coupon.endsAt < now) return invalid("Coupon has expired");
    if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) return invalid("Coupon usage limit has been reached");
    if (coupon.minimumOrderAmount && ctx.orderAmount < Number(coupon.minimumOrderAmount)) {
      return invalid(`Minimum order amount for this coupon is ₹${Number(coupon.minimumOrderAmount)}`);
    }
    if (coupon.perCustomerLimit != null && ctx.customerId) {
      const used = await db.couponUsage.count({ where: { couponId: coupon.id, customerId: ctx.customerId } });
      if (used >= coupon.perCustomerLimit) return invalid("You have already used this coupon the maximum number of times");
    }

    // Product / category restriction
    let eligible = ctx.orderAmount;
    const restrictedProducts = coupon.applicableProducts;
    const restrictedCategories = coupon.applicableCategories;
    if (restrictedProducts.length || restrictedCategories.length) {
      const ids = ctx.lines?.map((l) => l.productId) ?? ctx.productIds ?? [];
      if (!ids.length) return invalid("This coupon applies only to selected products");
      const inCategory = restrictedCategories.length
        ? new Set((await db.productCategoryMap.findMany({ where: { productId: { in: ids }, categoryId: { in: restrictedCategories } }, select: { productId: true } })).map((m) => m.productId))
        : new Set<string>();
      const isEligible = (pid: string) => restrictedProducts.includes(pid) || inCategory.has(pid);
      if (!ids.some(isEligible)) return invalid("This coupon does not apply to the items in your order");
      if (ctx.lines) eligible = ctx.lines.filter((l) => isEligible(l.productId)).reduce((s, l) => s + Number(l.total), 0);
    }

    let discount = 0;
    if (coupon.type === CouponType.PERCENTAGE) {
      discount = (eligible * Number(coupon.value)) / 100;
      if (coupon.maximumDiscountAmount) discount = Math.min(discount, Number(coupon.maximumDiscountAmount));
    } else if (coupon.type === CouponType.FIXED_AMOUNT) {
      discount = Math.min(Number(coupon.value), eligible);
    }
    discount = round2(Math.min(discount, ctx.orderAmount));
    const freeShipping = coupon.type === CouponType.FREE_SHIPPING;
    return {
      valid: true, discountAmount: discount, freeShipping, couponId: coupon.id,
      message: freeShipping ? "Free shipping applied" : `Coupon applied: you save ₹${discount}`,
      coupon: { id: coupon.id, code: coupon.code, name: coupon.name, type: coupon.type },
    };
  }

  /** Public endpoint. Per-customer limits are only enforceable when the caller is logged in. */
  async validate(dto: ValidateCouponDto, customerId?: string) {
    const { valid, discountAmount, message, freeShipping } = await this.evaluate(dto.code, { orderAmount: dto.orderAmount, productIds: dto.productIds, customerId });
    return { valid, discountAmount, message, freeShipping };
  }

  /**
   * Records usage inside the order transaction. The conditional UPDATE makes the usage limit race-safe.
   */
  async recordUsage(db: Prisma.TransactionClient, p: { couponId: string; orderId: string; customerId?: string | null; discountAmount: number }) {
    const bumped = await db.$executeRaw`
      UPDATE "Coupon" SET "usedCount" = "usedCount" + 1, "updatedAt" = NOW()
      WHERE "id" = ${p.couponId} AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit")`;
    if (bumped !== 1) throw new BadRequestException("Coupon usage limit has been reached");
    await db.couponUsage.create({ data: { couponId: p.couponId, orderId: p.orderId, customerId: p.customerId ?? null, discountAmount: p.discountAmount } });
  }

  /** Undo usage when an order is cancelled before it was fulfilled. */
  async releaseUsage(db: Prisma.TransactionClient, orderId: string) {
    const usages = await db.couponUsage.findMany({ where: { orderId } });
    for (const u of usages) {
      await db.$executeRaw`UPDATE "Coupon" SET "usedCount" = GREATEST("usedCount" - 1, 0) WHERE "id" = ${u.couponId}`;
    }
    await db.couponUsage.deleteMany({ where: { orderId } });
  }

  // ── admin ───────────────────────────────────────────────────────────────

  async list(q: CouponQueryDto) {
    const where: Prisma.CouponWhereInput = {
      ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      ...(q.search ? { OR: [{ code: { contains: q.search, mode: "insensitive" } }, { name: { contains: q.search, mode: "insensitive" } }] } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.coupon.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" } }),
      this.prisma.coupon.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  create(dto: CreateCouponDto) {
    this.assertRules(dto.type, dto.value, dto.startsAt, dto.endsAt);
    return this.prisma.coupon.create({
      data: { ...dto, value: dto.type === CouponType.FREE_SHIPPING ? 0 : dto.value, applicableProducts: dto.applicableProducts ?? [], applicableCategories: dto.applicableCategories ?? [] },
    });
  }

  async update(id: string, dto: UpdateCouponDto) {
    const current = await this.prisma.coupon.findUniqueOrThrow({ where: { id } });
    this.assertRules(dto.type ?? current.type, dto.value ?? Number(current.value), dto.startsAt ?? current.startsAt ?? undefined, dto.endsAt ?? current.endsAt ?? undefined);
    return this.prisma.coupon.update({ where: { id }, data: dto });
  }

  /** Soft delete: usage history must stay intact. */
  remove(id: string) {
    return this.prisma.coupon.update({ where: { id }, data: { isActive: false } });
  }

  async usage(id: string, q: PaginationDto) {
    await this.prisma.coupon.findUniqueOrThrow({ where: { id }, select: { id: true } });
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.couponUsage.findMany({
        where: { couponId: id }, ...skipTake(q), orderBy: { usedAt: "desc" },
        include: { order: { select: { id: true, orderNumber: true, totalAmount: true } }, customer: { select: { id: true, email: true, firstName: true, lastName: true } } },
      }),
      this.prisma.couponUsage.count({ where: { couponId: id } }),
    ]);
    return paginated(rows, total, q);
  }

  private assertRules(type: CouponType, value: number, startsAt?: Date, endsAt?: Date) {
    if (type === CouponType.PERCENTAGE && (value <= 0 || value > 100)) throw new BadRequestException("Percentage value must be between 0 and 100");
    if (startsAt && endsAt && endsAt <= startsAt) throw new BadRequestException("endsAt must be after startsAt");
  }
}
