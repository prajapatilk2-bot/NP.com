import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { DiscountType, Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../../common/dto/pagination.dto";
import { assertWindow, promoStatus, statusWhere } from "../common";
import type { CreateFlashSaleDto, PromoQueryDto, UpdateFlashSaleDto } from "../promotions.dto";
import { PromotionPricingService } from "../pricing/pricing.service";

const withStatus = <T extends { isActive: boolean; startsAt: Date | null; endsAt: Date | null }>(r: T) => ({ ...r, status: promoStatus(r) });

@Injectable()
export class FlashSalesService {
  constructor(private readonly prisma: PrismaClient, private readonly pricing: PromotionPricingService) {}

  async list(q: PromoQueryDto) {
    const where: Prisma.FlashSaleWhereInput = { deletedAt: null, ...(statusWhere(q.status, new Date(), false) as Prisma.FlashSaleWhereInput), ...(q.search ? { name: { contains: q.search, mode: "insensitive" } } : {}) };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.flashSale.findMany({ where, ...skipTake(q), orderBy: { startsAt: "desc" } }),
      this.prisma.flashSale.count({ where }),
    ]);
    return paginated(rows.map(withStatus), total, q);
  }

  async get(id: string) {
    const r = await this.prisma.flashSale.findFirst({ where: { id, deletedAt: null } });
    if (!r) throw new NotFoundException("Flash sale not found");
    return withStatus(r);
  }

  async create(dto: CreateFlashSaleDto) {
    this.assertRules(dto.discountType, dto.discountValue, dto.startsAt, dto.endsAt);
    const r = await this.prisma.flashSale.create({ data: { ...dto, productIds: dto.productIds ?? [], categoryIds: dto.categoryIds ?? [] } });
    this.pricing.invalidate();
    return withStatus(r);
  }

  async update(id: string, dto: UpdateFlashSaleDto) {
    const cur = await this.get(id);
    this.assertRules(dto.discountType ?? cur.discountType, dto.discountValue ?? Number(cur.discountValue), dto.startsAt ?? cur.startsAt, dto.endsAt ?? cur.endsAt);
    const r = await this.prisma.flashSale.update({ where: { id }, data: dto });
    this.pricing.invalidate();
    return withStatus(r);
  }

  /** Soft delete: deactivates and stamps deletedAt (orders keep their own discount snapshot). */
  async remove(id: string) {
    await this.get(id);
    await this.prisma.flashSale.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
    this.pricing.invalidate();
    return { id, deleted: true };
  }

  /**
   * PUBLIC: currently active sales, with category scopes expanded to product ids so the storefront can badge products without extra lookups.
   * `wholeCatalogue` = no scope (every product).
   */
  async activePublic(now = new Date()) {
    const sales = await this.prisma.flashSale.findMany({ where: { isActive: true, deletedAt: null, startsAt: { lte: now }, endsAt: { gte: now } }, orderBy: { endsAt: "asc" } });
    const catIds = [...new Set(sales.flatMap((s) => s.categoryIds))];
    const mapped = catIds.length ? await this.prisma.productCategoryMap.findMany({ where: { categoryId: { in: catIds }, product: { isActive: true } }, select: { productId: true, categoryId: true } }) : [];
    return sales.map((s) => ({
      id: s.id, name: s.name, discountType: s.discountType, discountValue: Number(s.discountValue), startsAt: s.startsAt, endsAt: s.endsAt,
      wholeCatalogue: !s.productIds.length && !s.categoryIds.length,
      productIds: [...new Set([...s.productIds, ...mapped.filter((m) => s.categoryIds.includes(m.categoryId)).map((m) => m.productId)])],
    }));
  }

  private assertRules(type: DiscountType, value: number, startsAt?: Date | null, endsAt?: Date | null) {
    if (type === DiscountType.PERCENTAGE && (value <= 0 || value > 100)) throw new BadRequestException("Percentage value must be between 0 and 100");
    assertWindow(startsAt, endsAt);
  }
}
