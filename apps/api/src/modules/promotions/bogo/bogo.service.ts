import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { DiscountType, Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../../common/dto/pagination.dto";
import { assertWindow, promoStatus, statusWhere } from "../common";
import type { CreateBogoDto, PromoQueryDto, UpdateBogoDto } from "../promotions.dto";
import { PromotionPricingService } from "../pricing/pricing.service";

const withStatus = <T extends { isActive: boolean; startsAt: Date | null; endsAt: Date | null }>(r: T) => ({ ...r, status: promoStatus(r) });

@Injectable()
export class BogoService {
  constructor(private readonly prisma: PrismaClient, private readonly pricing: PromotionPricingService) {}

  async list(q: PromoQueryDto) {
    const where: Prisma.BogoWhereInput = { deletedAt: null, ...(statusWhere(q.status) as Prisma.BogoWhereInput), ...(q.search ? { name: { contains: q.search, mode: "insensitive" } } : {}) };
    const [rows, total] = await this.prisma.$transaction([this.prisma.bogo.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" } }), this.prisma.bogo.count({ where })]);
    return paginated(rows.map(withStatus), total, q);
  }

  async get(id: string) {
    const r = await this.prisma.bogo.findFirst({ where: { id, deletedAt: null } });
    if (!r) throw new NotFoundException("BOGO offer not found");
    return withStatus(r);
  }

  async create(dto: CreateBogoDto) {
    this.assertRules(dto.getDiscountType, dto.getDiscountValue, dto.startsAt, dto.endsAt);
    const r = await this.prisma.bogo.create({ data: { ...dto, getProductIds: dto.getProductIds ?? [] } });
    this.pricing.invalidate();
    return withStatus(r);
  }

  async update(id: string, dto: UpdateBogoDto) {
    const cur = await this.get(id);
    this.assertRules(dto.getDiscountType ?? cur.getDiscountType, dto.getDiscountValue ?? Number(cur.getDiscountValue), dto.startsAt === undefined ? cur.startsAt : dto.startsAt, dto.endsAt === undefined ? cur.endsAt : dto.endsAt);
    const r = await this.prisma.bogo.update({ where: { id }, data: dto });
    this.pricing.invalidate();
    return withStatus(r);
  }

  async remove(id: string) {
    await this.get(id);
    await this.prisma.bogo.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
    this.pricing.invalidate();
    return { id, deleted: true };
  }

  /** PUBLIC: offers that are live now (storefront can show "Buy 1 Get 1" messaging). */
  async activePublic(now = new Date()) {
    const rows = await this.prisma.bogo.findMany({ where: { isActive: true, deletedAt: null, ...(statusWhere("active", now) as Prisma.BogoWhereInput) }, orderBy: { createdAt: "desc" } });
    return rows.map((b) => ({
      id: b.id, name: b.name, startsAt: b.startsAt, endsAt: b.endsAt, buyProductIds: b.buyProductIds, buyQuantity: b.buyQuantity,
      getProductIds: b.getProductIds, getQuantity: b.getQuantity, getDiscountType: b.getDiscountType, getDiscountValue: Number(b.getDiscountValue), maxUsesPerOrder: b.maxUsesPerOrder,
    }));
  }

  private assertRules(type: DiscountType, value: number, startsAt?: Date | null, endsAt?: Date | null) {
    if (type === DiscountType.PERCENTAGE && (value <= 0 || value > 100)) throw new BadRequestException("Percentage value must be between 0 and 100");
    assertWindow(startsAt, endsAt);
  }
}
