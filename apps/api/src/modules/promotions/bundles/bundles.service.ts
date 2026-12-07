import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../../common/dto/pagination.dto";
import { slugify } from "../../../common/utils/slug.util";
import { InventoryService } from "../../inventory/inventory.service";
import { assertWindow, promoStatus, statusWhere } from "../common";
import { PromotionPricingService } from "../pricing/pricing.service";
import type { BundleItemDto, CreateBundleDto, PromoQueryDto, UpdateBundleDto } from "../promotions.dto";

const INCLUDE = {
  items: {
    orderBy: { id: "asc" as const },
    include: { variant: { include: { product: { select: { id: true, name: true, slug: true, isActive: true, images: { orderBy: { sortOrder: "asc" as const }, take: 1, select: { url: true, altText: true } } } }, images: { orderBy: { sortOrder: "asc" as const }, take: 1, select: { url: true, altText: true } } } } },
  },
} satisfies Prisma.BundleInclude;
type BundleRow = Prisma.BundleGetPayload<{ include: typeof INCLUDE }>;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

@Injectable()
export class BundlesService {
  constructor(private readonly prisma: PrismaClient, private readonly pricing: PromotionPricingService, private readonly inventory: InventoryService) {}

  /** API shape: MRP and savings are computed from CURRENT variant prices. */
  private shape(b: BundleRow) {
    const items = b.items.map((i) => {
      const unitPrice = Number(i.variant.price);
      const image = i.variant.images[0] ?? i.variant.product.images[0] ?? null;
      return { id: i.id, variantId: i.variantId, productId: i.variant.productId, productName: i.variant.product.name, productSlug: i.variant.product.slug, variantName: i.variant.name, sku: i.variant.sku, quantity: i.quantity, unitPrice, lineMrp: round2(unitPrice * i.quantity), image, active: i.variant.isActive && i.variant.product.isActive };
    });
    const mrpTotal = round2(items.reduce((s, i) => s + i.lineMrp, 0));
    const bundlePrice = Number(b.bundlePrice);
    const savings = Math.max(0, round2(mrpTotal - bundlePrice));
    return {
      id: b.id, name: b.name, slug: b.slug, description: b.description, bundlePrice, isActive: b.isActive, startsAt: b.startsAt, endsAt: b.endsAt, createdAt: b.createdAt, updatedAt: b.updatedAt,
      status: promoStatus(b), mrpTotal, savings, savingsPercent: mrpTotal > 0 ? Math.round((savings / mrpTotal) * 100) : 0, items,
    };
  }

  async list(q: PromoQueryDto) {
    const where: Prisma.BundleWhereInput = { ...(statusWhere(q.status) as Prisma.BundleWhereInput), ...(q.search ? { name: { contains: q.search, mode: "insensitive" } } : {}) };
    const [rows, total] = await this.prisma.$transaction([this.prisma.bundle.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" }, include: INCLUDE }), this.prisma.bundle.count({ where })]);
    return paginated(rows.map((r) => this.shape(r)), total, q);
  }

  async get(id: string) {
    const r = await this.prisma.bundle.findUnique({ where: { id }, include: INCLUDE });
    if (!r) throw new NotFoundException("Bundle not found");
    return this.shape(r);
  }

  async create(dto: CreateBundleDto) {
    assertWindow(dto.startsAt, dto.endsAt);
    await this.assertItems(dto.items, dto.bundlePrice);
    const slug = await this.uniqueSlug(dto.slug ?? slugify(dto.name));
    const { items, ...rest } = dto;
    const r = await this.prisma.bundle.create({ data: { ...rest, slug, items: { create: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })) } }, include: INCLUDE });
    this.pricing.invalidate();
    return this.shape(r);
  }

  async update(id: string, dto: UpdateBundleDto) {
    const cur = await this.get(id);
    assertWindow(dto.startsAt === undefined ? cur.startsAt : dto.startsAt, dto.endsAt === undefined ? cur.endsAt : dto.endsAt);
    const items = dto.items ?? cur.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity }));
    await this.assertItems(items, dto.bundlePrice ?? cur.bundlePrice);
    if (dto.slug && dto.slug !== cur.slug && (await this.prisma.bundle.findUnique({ where: { slug: dto.slug }, select: { id: true } }))) throw new ConflictException("Slug already in use");
    const { items: newItems, ...rest } = dto;
    const r = await this.prisma.bundle.update({
      where: { id },
      data: { ...rest, ...(newItems ? { items: { deleteMany: {}, create: newItems.map((i) => ({ variantId: i.variantId, quantity: i.quantity })) } } : {}) },
      include: INCLUDE,
    });
    this.pricing.invalidate();
    return this.shape(r);
  }

  /** Hard delete: carts holding it lose the line (cascade); past orders keep their own per-item snapshot. */
  async remove(id: string) {
    await this.get(id);
    await this.prisma.bundle.delete({ where: { id } });
    this.pricing.invalidate();
    return { id, deleted: true };
  }

  // ── public ──────────────────────────────────────────────────────────────

  private async withStock(shaped: ReturnType<BundlesService["shape"]>) {
    const avail = await Promise.all(shaped.items.map((i) => this.inventory.getAvailable(i.variantId).catch(() => 0)));
    return { ...shaped, inStock: shaped.items.every((i, idx) => i.active && (avail[idx] ?? 0) >= i.quantity) };
  }
  private liveWhere(now = new Date()): Prisma.BundleWhereInput { return { ...(statusWhere("active", now) as Prisma.BundleWhereInput) }; }

  async listPublic() {
    const rows = await this.prisma.bundle.findMany({ where: this.liveWhere(), orderBy: { createdAt: "desc" }, include: INCLUDE, take: 100 });
    return Promise.all(rows.map((r) => this.withStock(this.shape(r))));
  }

  async getPublic(slug: string) {
    const r = await this.prisma.bundle.findFirst({ where: { slug, ...this.liveWhere() }, include: INCLUDE });
    if (!r) throw new NotFoundException("Bundle not found");
    return this.withStock(this.shape(r));
  }

  // ── helpers ─────────────────────────────────────────────────────────────

  private async assertItems(items: BundleItemDto[], bundlePrice: number | Prisma.Decimal) {
    const ids = items.map((i) => i.variantId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException("Each variant can appear only once in a bundle (raise its quantity instead)");
    const variants = await this.prisma.productVariant.findMany({ where: { id: { in: ids } }, include: { product: { select: { isActive: true } } } });
    if (variants.length !== ids.length) throw new BadRequestException("One or more variants do not exist");
    if (variants.some((v) => !v.isActive || !v.product.isActive)) throw new BadRequestException("Bundles can only contain active products");
    const mrp = round2(items.reduce((s, i) => s + Number(variants.find((v) => v.id === i.variantId)!.price) * i.quantity, 0));
    if (Number(bundlePrice) > mrp) throw new BadRequestException(`Bundle price (₹${Number(bundlePrice)}) cannot exceed the items' total MRP (₹${mrp})`);
  }

  private async uniqueSlug(base: string) {
    const root = base || "bundle";
    for (let n = 0; n < 50; n++) {
      const slug = n === 0 ? root : `${root}-${n + 1}`;
      if (!(await this.prisma.bundle.findUnique({ where: { slug }, select: { id: true } }))) return slug;
    }
    throw new ConflictException("Could not generate a unique slug");
  }
}
