import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { toJson } from "../../common/utils/json.util";
import type { CmsListQueryDto, CreateBannerDto, CreatePageDto, MenuLocation, UpdateBannerDto, UpdateMenuDto, UpdatePageDto } from "./dto/cms.dto";

export const HOMEPAGE_SLUG = "homepage";
const HOMEPAGE_FEATURED_COUNT = 8;

@Injectable()
export class CmsService {
  constructor(private readonly prisma: PrismaClient) {}

  // ── public ──────────────────────────────────────────────────────────────

  async publicPage(slug: string) {
    const page = await this.prisma.cmsPage.findFirst({ where: { slug, isPublished: true } });
    if (!page) throw new NotFoundException("Page not found");
    return page;
  }

  private activeBannerWhere(now = new Date()): Prisma.BannerWhereInput {
    return {
      isActive: true,
      AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gte: now } }] }],
    };
  }

  /**
   * Anonymous visitors only see untargeted banners. A signed-in customer also sees banners aimed at segments they belong to,
   * and those come first (then by sortOrder).
   */
  async publicBanners(customerId?: string) {
    const segmentIds = customerId
      ? (await this.prisma.customerSegmentMembership.findMany({ where: { customerId, isActive: true }, select: { segmentId: true } })).map((m) => m.segmentId)
      : [];
    const rows = await this.prisma.banner.findMany({
      where: { AND: [this.activeBannerWhere(), { OR: [{ targetSegmentId: null }, ...(segmentIds.length ? [{ targetSegmentId: { in: segmentIds } }] : [])] }] },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: { imageMedia: true, mobileImageMedia: true, tabletImageMedia: true },
    });
    return [...rows.filter((b) => b.targetSegmentId), ...rows.filter((b) => !b.targetSegmentId)];
  }

  async publicMenu(location: MenuLocation) {
    const menu = await this.prisma.navigationMenu.findFirst({ where: { location, isActive: true } });
    if (!menu) throw new NotFoundException("Menu not found");
    return menu;
  }

  /** Composite for the storefront home: banners + featured products + the "homepage" page's sections. */
  async homepage(customerId?: string) {
    const [banners, featured, page] = await Promise.all([
      this.publicBanners(customerId),
      this.prisma.product.findMany({
        where: { isActive: true, isFeatured: true }, orderBy: { createdAt: "desc" }, take: HOMEPAGE_FEATURED_COUNT,
        select: {
          id: true, slug: true, name: true, shortDescription: true,
          images: { orderBy: { sortOrder: "asc" }, take: 2, select: { url: true, altText: true } },
          variants: { where: { isActive: true }, orderBy: { price: "asc" }, take: 1, select: { price: true, comparePrice: true } },
        },
      }),
      this.prisma.cmsPage.findFirst({ where: { slug: HOMEPAGE_SLUG, isPublished: true } }),
    ]);
    return {
      banners,
      featuredProducts: featured.map(({ variants, ...p }) => ({ ...p, price: variants[0]?.price ?? null, comparePrice: variants[0]?.comparePrice ?? null })),
      sections: page?.sections ?? [],
      page: page ? { title: page.title, metaTitle: page.metaTitle, metaDescription: page.metaDescription } : null,
    };
  }

  // ── admin: pages ────────────────────────────────────────────────────────

  async listPages(q: CmsListQueryDto) {
    const where: Prisma.CmsPageWhereInput = q.search ? { OR: [{ title: { contains: q.search, mode: "insensitive" } }, { slug: { contains: q.search, mode: "insensitive" } }] } : {};
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.cmsPage.findMany({ where, ...skipTake(q), orderBy: { updatedAt: "desc" } }),
      this.prisma.cmsPage.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  createPage(dto: CreatePageDto) {
    const { sections, ...rest } = dto;
    return this.prisma.cmsPage.create({ data: { ...rest, sections: toJson(sections ?? []), publishedAt: dto.isPublished ? new Date() : null } });
  }

  async updatePage(id: string, dto: UpdatePageDto) {
    const current = await this.prisma.cmsPage.findUnique({ where: { id }, select: { isPublished: true, publishedAt: true } });
    if (!current) throw new NotFoundException("Page not found");
    const { sections, ...rest } = dto;
    // publishedAt is set when a page first goes live and cleared when unpublished.
    const publishedAt = dto.isPublished === undefined ? undefined : dto.isPublished ? current.publishedAt ?? new Date() : null;
    return this.prisma.cmsPage.update({ where: { id }, data: { ...rest, ...(sections ? { sections: toJson(sections) } : {}), ...(publishedAt !== undefined ? { publishedAt } : {}) } });
  }

  async deletePage(id: string) {
    await this.prisma.cmsPage.delete({ where: { id } });
    return { id, deleted: true };
  }

  // ── admin: banners ──────────────────────────────────────────────────────

  async listBanners(q: CmsListQueryDto) {
    const where: Prisma.BannerWhereInput = q.search ? { name: { contains: q.search, mode: "insensitive" } } : {};
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.banner.findMany({ where, ...skipTake(q), orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }], include: { imageMedia: true, mobileImageMedia: true, tabletImageMedia: true } }),
      this.prisma.banner.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  private async assertSegment(id?: string | null) {
    if (id && !(await this.prisma.customerSegment.findFirst({ where: { id, deletedAt: null }, select: { id: true } }))) throw new BadRequestException("Target segment not found");
  }

  async createBanner(dto: CreateBannerDto) {
    this.assertSchedule(dto.startsAt, dto.endsAt);
    await this.assertSegment(dto.targetSegmentId);
    return this.prisma.banner.create({ data: dto });
  }

  async updateBanner(id: string, dto: UpdateBannerDto) {
    const current = await this.prisma.banner.findUnique({ where: { id }, select: { startsAt: true, endsAt: true } });
    if (!current) throw new NotFoundException("Banner not found");
    this.assertSchedule(dto.startsAt ?? current.startsAt ?? undefined, dto.endsAt ?? current.endsAt ?? undefined);
    await this.assertSegment(dto.targetSegmentId);
    return this.prisma.banner.update({ where: { id }, data: dto });
  }

  async deleteBanner(id: string) {
    await this.prisma.banner.delete({ where: { id } });
    return { id, deleted: true };
  }

  // ── admin: menus ────────────────────────────────────────────────────────

  listMenus() {
    return this.prisma.navigationMenu.findMany({ orderBy: { location: "asc" } });
  }

  /** Rejects script-capable URLs anywhere in the menu JSON (hrefs, banner/image urls …) and oversized payloads. Plain text fields are escaped by React on render. */
  private assertSafeMenu(items: unknown, config: unknown) {
    const bad = (v: string) => /^\s*(javascript|data|vbscript):/i.test(v);
    const walk = (v: unknown, key = "", depth = 0): void => {
      if (depth > 8) throw new BadRequestException("Menu is nested too deeply");
      if (typeof v === "string") {
        if (/(href|url|link|image)$/i.test(key) && bad(v)) throw new BadRequestException(`Unsafe URL in "${key}"`);
      } else if (Array.isArray(v)) v.forEach((x) => walk(x, key, depth + 1));
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
    };
    walk(items); walk(config);
    if (JSON.stringify(items).length + JSON.stringify(config ?? {}).length > 60_000) throw new BadRequestException("Menu is too large");
  }

  updateMenu(location: MenuLocation, dto: UpdateMenuDto) {
    this.assertSafeMenu(dto.items, dto.config);
    return this.prisma.navigationMenu.upsert({
      where: { location },
      update: { items: toJson(dto.items), ...(dto.config !== undefined ? { config: toJson(dto.config) } : {}), ...(dto.name ? { name: dto.name } : {}), ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}) },
      create: { location, name: dto.name ?? location.charAt(0).toUpperCase() + location.slice(1), items: toJson(dto.items), config: toJson(dto.config ?? {}), isActive: dto.isActive ?? true },
    });
  }

  private assertSchedule(startsAt?: Date, endsAt?: Date) {
    if (startsAt && endsAt && endsAt <= startsAt) throw new BadRequestException("endsAt must be after startsAt");
  }
}
