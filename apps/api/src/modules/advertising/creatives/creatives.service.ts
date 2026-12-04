import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { CreativeStatus, Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../../common/dto/pagination.dto";
import { toJson } from "../../../common/utils/json.util";
import type { CreateCreativeDto, CreativeQueryDto, UpdateCreativeDto } from "../dto/advertising.dto";
import { performanceOf } from "../performance";

const WITH_PRODUCT = { product: { select: { id: true, name: true } } } satisfies Prisma.AdCreativeInclude;

@Injectable()
export class CreativesService {
  constructor(private readonly prisma: PrismaClient) {}

  private withStats<T extends { impressions: number; clicks: number; conversions: number; revenue: Prisma.Decimal; spend: Prisma.Decimal }>(c: T) {
    return { ...c, performance: performanceOf(c) };
  }

  async list(q: CreativeQueryDto) {
    const where: Prisma.AdCreativeWhereInput = {
      ...(q.status ? { status: q.status } : {}), ...(q.productId ? { productId: q.productId } : {}), ...(q.type ? { type: q.type } : {}),
      ...(q.platform ? { platforms: { has: q.platform } } : {}),
      ...(q.search ? { name: { contains: q.search, mode: "insensitive" } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.adCreative.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" }, include: WITH_PRODUCT }),
      this.prisma.adCreative.count({ where }),
    ]);
    return paginated(rows.map((r) => this.withStats(r)), total, q);
  }

  async get(id: string) {
    const c = await this.prisma.adCreative.findUnique({ where: { id }, include: WITH_PRODUCT });
    if (!c) throw new NotFoundException("Creative not found");
    return this.withStats(c);
  }

  private async assertRefs(d: { productId?: string | null; categoryId?: string | null; offerId?: string | null; startsAt?: Date | null; endsAt?: Date | null }) {
    if (d.productId && !(await this.prisma.product.count({ where: { id: d.productId } }))) throw new BadRequestException("productId does not match a product");
    if (d.categoryId && !(await this.prisma.productCategory.count({ where: { id: d.categoryId } }))) throw new BadRequestException("categoryId does not match a category");
    if (d.offerId && !(await this.prisma.coupon.count({ where: { id: d.offerId } }))) throw new BadRequestException("offerId does not match a coupon");
    if (d.startsAt && d.endsAt && d.endsAt <= d.startsAt) throw new BadRequestException("endsAt must be after startsAt");
  }

  async create(dto: CreateCreativeDto, adminId: string) {
    await this.assertRefs(dto);
    const c = await this.prisma.adCreative.create({ data: { ...dto, name: dto.name.trim(), platforms: dto.platforms ?? [] }, include: WITH_PRODUCT });
    await this.audit(adminId, "CREATIVE_CREATE", c.id, null, { name: c.name, type: c.type });
    return this.withStats(c);
  }

  async update(id: string, dto: UpdateCreativeDto, adminId: string) {
    const before = await this.get(id);
    await this.assertRefs({ ...dto, startsAt: dto.startsAt === undefined ? before.startsAt : dto.startsAt, endsAt: dto.endsAt === undefined ? before.endsAt : dto.endsAt });
    const c = await this.prisma.adCreative.update({ where: { id }, data: { ...dto, ...(dto.name ? { name: dto.name.trim() } : {}) } as Prisma.AdCreativeUncheckedUpdateInput, include: WITH_PRODUCT });
    await this.audit(adminId, "CREATIVE_UPDATE", id, { status: before.status, isActive: before.isActive }, { status: c.status, isActive: c.isActive });
    return this.withStats(c);
  }

  /** Soft delete: ARCHIVED + inactive, so history and attribution rows keep their references. */
  async archive(id: string, adminId: string) {
    await this.get(id);
    await this.prisma.adCreative.update({ where: { id }, data: { status: CreativeStatus.ARCHIVED, isActive: false } });
    await this.audit(adminId, "CREATIVE_ARCHIVE", id, null, null);
    return { success: true };
  }

  async performance(id: string) {
    const c = await this.prisma.adCreative.findUnique({ where: { id }, select: { impressions: true, clicks: true, conversions: true, revenue: true, spend: true } });
    if (!c) throw new NotFoundException("Creative not found");
    return performanceOf(c);
  }

  private audit(adminId: string, action: string, entityId: string, before: unknown, after: unknown) {
    return this.prisma.auditLog.create({ data: { adminUserId: adminId, action, entity: "AdCreative", entityId, before: before ? toJson(before) : undefined, after: after ? toJson(after) : undefined } });
  }
}
