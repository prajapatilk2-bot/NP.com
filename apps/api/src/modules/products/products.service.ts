import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import type { ReorderItemDto } from "../../common/dto/reorder.dto";
import { toJson } from "../../common/utils/json.util";
import { slugify } from "../../common/utils/slug.util";
import type { AddImageDto, CreateProductDto, CreateVariantDto, ProductQueryDto, SearchQueryDto, UpdateDimensionsDto, UpdateProductDto, UpdateVariantDto } from "./dto/product.dto";

const LIST_INCLUDE = {
  images: { orderBy: { sortOrder: "asc" as const }, take: 2, include: { media: true } },
  variants: { where: { isActive: true }, orderBy: { price: "asc" as const }, include: { inventory: { select: { quantity: true, reservedQuantity: true } } } },
  categoryMaps: { include: { category: { select: { id: true, slug: true, name: true } } } },
  memberProductPrice: true,
} satisfies Prisma.ProductInclude;

const DETAIL_INCLUDE = {
  images: { orderBy: { sortOrder: "asc" as const }, include: { media: true } },
  variants: { where: { isActive: true }, orderBy: { price: "asc" as const }, include: { inventory: { select: { quantity: true, reservedQuantity: true } } } },
  categoryMaps: { include: { category: { select: { id: true, slug: true, name: true, parentId: true } } } },
  memberProductPrice: true,
} satisfies Prisma.ProductInclude;

type ProductWithVariants = Prisma.ProductGetPayload<{ include: typeof DETAIL_INCLUDE }>;

/** Adds computed stock + price range and hides raw per-warehouse rows and cost price. */
function shape(p: ProductWithVariants, opts: { admin?: boolean } = {}) {
  const variants = p.variants.map(({ inventory, costPrice, ...v }) => {
    const availableQuantity = inventory.reduce((s, i) => s + Math.max(0, i.quantity - i.reservedQuantity), 0);
    return { ...v, ...(opts.admin ? { costPrice } : {}), availableQuantity, inStock: availableQuantity > 0 };
  });
  const prices = variants.map((v) => Number(v.price));
  const { categoryMaps, memberProductPrice, ...rest } = p;
  return {
    ...rest,
    variants,
    categories: categoryMaps.map((m) => m.category),
    minPrice: prices.length ? Math.min(...prices) : null,
    maxPrice: prices.length ? Math.max(...prices) : null,
    inStock: variants.some((v) => v.inStock),
    ...(memberProductPrice ? {
      memberPrice: memberProductPrice.memberPrice ? Number(memberProductPrice.memberPrice) : null,
      isFreeForMembers: memberProductPrice.isFreeForMembers,
    } : {}),
  };
}

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaClient) {}

  // ── public ──────────────────────────────────────────────────────────────

  async list(q: ProductQueryDto, opts: { admin?: boolean } = {}) {
    const where = this.buildWhere(q, opts.admin === true);
    const include = opts.admin ? ADMIN_INCLUDE : LIST_INCLUDE;
    const priceDir = q.sort === "price-asc" || q.sort === "price_asc" ? 1 : q.sort === "price-desc" || q.sort === "price_desc" ? -1 : 0;

    if (priceDir) {
      // Prisma cannot order by an aggregate of a to-many relation, so rank ids by cheapest active variant here,
      // then load only the requested page. Cost is one narrow id+price scan, fine for catalogue-sized tables.
      const ranked = await this.prisma.product.findMany({ where, select: { id: true, createdAt: true, variants: { where: { isActive: true }, select: { price: true } } } });
      const minOf = (v: { price: unknown }[]) => (v.length ? Math.min(...v.map((x) => Number(x.price))) : Number.POSITIVE_INFINITY);
      ranked.sort((a, b) => (minOf(a.variants) - minOf(b.variants)) * priceDir || b.createdAt.getTime() - a.createdAt.getTime());
      const pageIds = ranked.slice((q.page - 1) * q.limit, q.page * q.limit).map((r) => r.id);
      const rows = await this.prisma.product.findMany({ where: { id: { in: pageIds } }, include });
      const byId = new Map(rows.map((r) => [r.id, r]));
      const ordered = pageIds.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => !!r);
      return paginated(ordered.map((p) => shape(p as ProductWithVariants, opts)), ranked.length, q);
    }

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({ where, ...skipTake(q), orderBy: this.orderBy(q.sort), include }),
      this.prisma.product.count({ where }),
    ]);
    return paginated(rows.map((p) => shape(p as ProductWithVariants, opts)), total, q);
  }

  async byIds(ids: string[]) {
    const unique = [...new Set(ids)];
    const rows = await this.prisma.product.findMany({ where: { id: { in: unique }, isActive: true }, include: DETAIL_INCLUDE });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return unique.flatMap((id) => { const p = byId.get(id); return p ? [shape(p)] : []; });
  }

  async search(q: SearchQueryDto) {
    const term = q.q.trim();
    // TODO: ILIKE today; move to Postgres tsvector / pg_trgm for ranking once catalogue grows.
    const where: Prisma.ProductWhereInput = {
      isActive: true,
      OR: [
        { name: { contains: term, mode: "insensitive" } },
        { shortDescription: { contains: term, mode: "insensitive" } },
        { description: { contains: term, mode: "insensitive" } },
        { tags: { has: term.toLowerCase() } },
        { variants: { some: { isActive: true, sku: { contains: term, mode: "insensitive" } } } },
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({ where, ...skipTake(q), orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }], include: LIST_INCLUDE }),
      this.prisma.product.count({ where }),
    ]);
    return paginated(rows.map((p) => shape(p as ProductWithVariants)), total, q);
  }

  async findBySlug(slug: string) {
    const p = await this.prisma.product.findFirst({ where: { slug, isActive: true }, include: DETAIL_INCLUDE });
    if (!p) throw new NotFoundException("Product not found");
    return shape(p);
  }

  async related(slug: string) {
    const product = await this.prisma.product.findFirst({ where: { slug, isActive: true }, select: { id: true, categoryMaps: { select: { categoryId: true } } } });
    if (!product) throw new NotFoundException("Product not found");
    const categoryIds = product.categoryMaps.map((m) => m.categoryId);
    if (!categoryIds.length) return [];
    const rows = await this.prisma.product.findMany({
      where: { isActive: true, id: { not: product.id }, categoryMaps: { some: { categoryId: { in: categoryIds } } } },
      orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }], take: 6, include: LIST_INCLUDE,
    });
    return rows.map((p) => shape(p as ProductWithVariants));
  }

  // ── admin ───────────────────────────────────────────────────────────────

  async adminFindById(id: string) {
    const p = await this.prisma.product.findUnique({ where: { id }, include: ADMIN_DETAIL_INCLUDE });
    if (!p) throw new NotFoundException("Product not found");
    return shape(p as unknown as ProductWithVariants, { admin: true });
  }

  async create(dto: CreateProductDto) {
    const slug = dto.slug ?? slugify(dto.name);
    if (!slug) throw new BadRequestException("Could not derive a slug from the name; provide one");
    const created = await this.prisma.product.create({
      data: {
        slug, name: dto.name, description: dto.description, shortDescription: dto.shortDescription,
        isActive: dto.isActive ?? true, isFeatured: dto.isFeatured ?? false,
        metaTitle: dto.metaTitle, metaDescription: dto.metaDescription, tags: dto.tags ?? [],
        categoryMaps: dto.categoryIds?.length ? { create: [...new Set(dto.categoryIds)].map((categoryId) => ({ categoryId })) } : undefined,
        variants: dto.variants?.length ? { create: dto.variants.map((v) => this.variantData(v)) } : undefined,
      },
      select: { id: true },
    });
    return this.adminFindById(created.id);
  }

  async update(id: string, dto: UpdateProductDto) {
    const { categoryIds, ...fields } = dto;
    await this.prisma.$transaction(async (tx) => {
      await tx.product.update({ where: { id }, data: fields });
      if (categoryIds) {
        await tx.productCategoryMap.deleteMany({ where: { productId: id } });
        if (categoryIds.length) await tx.productCategoryMap.createMany({ data: [...new Set(categoryIds)].map((categoryId) => ({ productId: id, categoryId })) });
      }
    });
    return this.adminFindById(id);
  }

  /** Soft delete: orders and carts keep referencing the product. */
  async updateDimensions(id: string, dto: UpdateDimensionsDto) {
    if (!(await this.prisma.product.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException("Product not found");
    return this.prisma.product.update({ where: { id }, data: { lengthCm: dto.lengthCm, widthCm: dto.widthCm, heightCm: dto.heightCm, weightGrams: dto.weightGrams }, select: { id: true, name: true, lengthCm: true, widthCm: true, heightCm: true, weightGrams: true } });
  }

  async softDelete(id: string) {
    await this.prisma.product.update({ where: { id }, data: { isActive: false } });
    return { id, isActive: false };
  }

  async addImage(productId: string, dto: AddImageDto) {
    if (dto.variantId) await this.assertVariant(productId, dto.variantId);
    const last = await this.prisma.productImage.aggregate({ where: { productId }, _max: { sortOrder: true } });
    return this.prisma.productImage.create({
      data: { productId, url: dto.url, altText: dto.altText, variantId: dto.variantId, sortOrder: dto.sortOrder ?? (last._max.sortOrder ?? -1) + 1 },
    });
  }

  async removeImage(productId: string, imageId: string) {
    const res = await this.prisma.productImage.deleteMany({ where: { id: imageId, productId } });
    if (res.count === 0) throw new NotFoundException("Image not found");
    return { id: imageId, deleted: true };
  }

  async reorderImages(productId: string, items: ReorderItemDto[]) {
    const ids = items.map((i) => i.id);
    const found = await this.prisma.productImage.count({ where: { productId, id: { in: ids } } });
    if (found !== new Set(ids).size) throw new BadRequestException("Some images do not belong to this product");
    await this.prisma.$transaction(items.map((i) => this.prisma.productImage.updateMany({ where: { id: i.id, productId }, data: { sortOrder: i.sortOrder } })));
    return this.prisma.productImage.findMany({ where: { productId }, orderBy: { sortOrder: "asc" } });
  }

  async createVariant(productId: string, dto: CreateVariantDto) {
    await this.assertProduct(productId);
    return this.prisma.productVariant.create({ data: { productId, ...this.variantData(dto) } });
  }

  async updateVariant(productId: string, variantId: string, dto: UpdateVariantDto) {
    await this.assertVariant(productId, variantId);
    const { attributes, ...rest } = dto;
    return this.prisma.productVariant.update({ where: { id: variantId }, data: { ...rest, ...(attributes ? { attributes: toJson(attributes) } : {}) } });
  }

  async softDeleteVariant(productId: string, variantId: string) {
    await this.assertVariant(productId, variantId);
    await this.prisma.productVariant.update({ where: { id: variantId }, data: { isActive: false } });
    return { id: variantId, isActive: false };
  }

  // ── helpers ─────────────────────────────────────────────────────────────

  private variantData(v: CreateVariantDto): Omit<Prisma.ProductVariantUncheckedCreateInput, "productId"> {
    const { attributes, ...rest } = v;
    return { ...rest, attributes: toJson(attributes ?? {}) };
  }

  private async assertProduct(id: string) {
    if (!(await this.prisma.product.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException("Product not found");
  }

  private async assertVariant(productId: string, variantId: string) {
    if (!(await this.prisma.productVariant.findFirst({ where: { id: variantId, productId }, select: { id: true } }))) throw new NotFoundException("Variant not found for this product");
  }

  private orderBy(sort: ProductQueryDto["sort"]): Prisma.ProductOrderByWithRelationInput | Prisma.ProductOrderByWithRelationInput[] {
    switch (sort) {
      case "featured": return [{ isFeatured: "desc" }, { createdAt: "desc" }];
      case "oldest": return { createdAt: "asc" };
      case "name_asc": return { name: "asc" };
      case "name_desc": return { name: "desc" };
      default: return { createdAt: "desc" };
    }
  }

  buildWhere(q: ProductQueryDto, admin: boolean): Prisma.ProductWhereInput {
    const and: Prisma.ProductWhereInput[] = [];
    if (q.categoryId) and.push({ categoryMaps: { some: { categoryId: q.categoryId } } });
    if (q.isFeatured !== undefined) and.push({ isFeatured: q.isFeatured });
    if (q.minPrice !== undefined || q.maxPrice !== undefined) {
      and.push({ variants: { some: { isActive: true, price: { ...(q.minPrice !== undefined ? { gte: q.minPrice } : {}), ...(q.maxPrice !== undefined ? { lte: q.maxPrice } : {}) } } } });
    }
    if (q.search) {
      and.push({ OR: [{ name: { contains: q.search, mode: "insensitive" } }, { variants: { some: { sku: { contains: q.search, mode: "insensitive" } } } }] });
    }
    return { isActive: admin ? q.isActive : true, AND: and };
  }
}

// Admin views include inactive variants and cost price.
const ADMIN_INCLUDE = {
  images: { orderBy: { sortOrder: "asc" as const }, take: 1 },
  variants: { orderBy: { price: "asc" as const }, include: { inventory: { select: { quantity: true, reservedQuantity: true } } } },
  categoryMaps: { include: { category: { select: { id: true, slug: true, name: true } } } },
} satisfies Prisma.ProductInclude;
const ADMIN_DETAIL_INCLUDE = {
  images: { orderBy: { sortOrder: "asc" as const } },
  variants: { orderBy: { price: "asc" as const }, include: { inventory: { select: { quantity: true, reservedQuantity: true } } } },
  categoryMaps: { include: { category: { select: { id: true, slug: true, name: true, parentId: true } } } },
} satisfies Prisma.ProductInclude;
