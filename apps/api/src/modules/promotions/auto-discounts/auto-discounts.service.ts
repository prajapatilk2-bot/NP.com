import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { DiscountType, Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../../common/dto/pagination.dto";
import { assertWindow, promoStatus, statusWhere } from "../common";
import type { CreateAutoDiscountDto, PromoQueryDto, UpdateAutoDiscountDto } from "../promotions.dto";
import { PromotionPricingService } from "../pricing/pricing.service";

const withStatus = <T extends { isActive: boolean; startsAt: Date | null; endsAt: Date | null }>(r: T) => ({ ...r, status: promoStatus(r) });
const strArr = (v: unknown, label: string) => {
  if (!Array.isArray(v) || !v.length || v.length > 200 || v.some((x) => typeof x !== "string" || !x)) throw new BadRequestException(`${label} must be a non-empty list of ids`);
};

@Injectable()
export class AutoDiscountsService {
  constructor(private readonly prisma: PrismaClient, private readonly pricing: PromotionPricingService) {}

  /** Strict check of the condition array (all must match at cart time). Unknown types are rejected here and fail closed in the engine. */
  static validateConditions(conditions: unknown): void {
    if (!Array.isArray(conditions)) throw new BadRequestException("conditions must be an array");
    if (!conditions.length) throw new BadRequestException("Add at least one condition (an unconditional rule would discount every cart)");
    for (const c of conditions as Record<string, unknown>[]) {
      switch (c?.type) {
        case "MIN_CART_VALUE": if (!(Number(c.value) > 0)) throw new BadRequestException("MIN_CART_VALUE needs a positive value"); break;
        case "MIN_ITEM_COUNT": if (!Number.isInteger(c.value) || Number(c.value) < 1) throw new BadRequestException("MIN_ITEM_COUNT needs a whole number ≥ 1"); break;
        case "PRODUCT_IN_CART": strArr(c.productIds, "PRODUCT_IN_CART.productIds"); break;
        case "CATEGORY_IN_CART": strArr(c.categoryIds, "CATEGORY_IN_CART.categoryIds"); break;
        case "FIRST_ORDER": break;
        case "CUSTOMER_TAG": strArr(c.tags, "CUSTOMER_TAG.tags"); break;
        default: throw new BadRequestException(`Unknown condition type "${String(c?.type)}"`);
      }
    }
  }

  async list(q: PromoQueryDto) {
    const where: Prisma.AutoDiscountWhereInput = { deletedAt: null, ...(statusWhere(q.status) as Prisma.AutoDiscountWhereInput), ...(q.search ? { name: { contains: q.search, mode: "insensitive" } } : {}) };
    const [rows, total] = await this.prisma.$transaction([this.prisma.autoDiscount.findMany({ where, ...skipTake(q), orderBy: [{ priority: "desc" }, { createdAt: "desc" }] }), this.prisma.autoDiscount.count({ where })]);
    return paginated(rows.map(withStatus), total, q);
  }

  async get(id: string) {
    const r = await this.prisma.autoDiscount.findFirst({ where: { id, deletedAt: null } });
    if (!r) throw new NotFoundException("Auto-discount not found");
    return withStatus(r);
  }

  async create(dto: CreateAutoDiscountDto) {
    AutoDiscountsService.validateConditions(dto.conditions);
    this.assertRules(dto.discountType, dto.discountValue, dto.startsAt, dto.endsAt);
    const { conditions, ...rest } = dto;
    const r = await this.prisma.autoDiscount.create({ data: { ...rest, conditions: conditions as Prisma.InputJsonValue } });
    this.pricing.invalidate();
    return withStatus(r);
  }

  async update(id: string, dto: UpdateAutoDiscountDto) {
    const cur = await this.get(id);
    if (dto.conditions) AutoDiscountsService.validateConditions(dto.conditions);
    this.assertRules(dto.discountType ?? cur.discountType, dto.discountValue ?? Number(cur.discountValue), dto.startsAt === undefined ? cur.startsAt : dto.startsAt, dto.endsAt === undefined ? cur.endsAt : dto.endsAt);
    const { conditions, ...rest } = dto;
    const r = await this.prisma.autoDiscount.update({ where: { id }, data: { ...rest, ...(conditions ? { conditions: conditions as Prisma.InputJsonValue } : {}) } });
    this.pricing.invalidate();
    return withStatus(r);
  }

  async remove(id: string) {
    await this.get(id);
    await this.prisma.autoDiscount.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
    this.pricing.invalidate();
    return { id, deleted: true };
  }

  private assertRules(type: DiscountType, value: number, startsAt?: Date | null, endsAt?: Date | null) {
    if (type === DiscountType.PERCENTAGE && (value <= 0 || value > 100)) throw new BadRequestException("Percentage value must be between 0 and 100");
    assertWindow(startsAt, endsAt);
  }
}
