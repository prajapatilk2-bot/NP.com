import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import { toJson } from "../../common/utils/json.util";
import type { CategorySeoDto, ProductSeoDto } from "./dto/seo.dto";
import { SEO_SETTING_DEFAULTS, SEO_SETTING_KEYS, STATIC_PAGES, type SeoSettingKey } from "./seo.constants";

const isSeoKey = (k: string): k is SeoSettingKey => (SEO_SETTING_KEYS as string[]).includes(k);
const isHttpUrl = (v: string) => { try { const u = new URL(v); return u.protocol === "http:" || u.protocol === "https:"; } catch { return false; } };

@Injectable()
export class SeoService {
  constructor(private readonly prisma: PrismaClient) {}

  /** { key: value } for every seo.* / general.* key; unset keys fall back to the documented defaults. */
  async getSettings(): Promise<Record<SeoSettingKey, string>> {
    const rows = await this.prisma.settings.findMany({ where: { key: { in: SEO_SETTING_KEYS } } });
    const byKey = new Map(rows.map((r) => [r.key, r.value]));
    return Object.fromEntries(SEO_SETTING_KEYS.map((k) => [k, byKey.get(k) ?? SEO_SETTING_DEFAULTS[k]])) as Record<SeoSettingKey, string>;
  }

  async updateSettings(values: Record<string, unknown>, adminId: string, ip?: string) {
    const entries = Object.entries(values);
    const unknown = entries.filter(([k]) => !isSeoKey(k)).map(([k]) => k);
    if (unknown.length) throw new BadRequestException(`Unknown SEO setting key(s): ${unknown.join(", ")}`);
    const bad = entries.filter(([, v]) => typeof v !== "string" || v.length > 500).map(([k]) => k);
    if (bad.length) throw new BadRequestException(`Values must be strings up to 500 characters: ${bad.join(", ")}`);
    const url = values["general.storefront_url"];
    if (typeof url === "string" && !isHttpUrl(url)) throw new BadRequestException("general.storefront_url must be a valid http(s) URL");
    const writes = entries as [string, string][];
    await this.prisma.$transaction([
      ...writes.map(([key, value]) => this.prisma.settings.upsert({ where: { key }, create: { key, value }, update: { value } })),
      this.prisma.auditLog.create({ data: { adminUserId: adminId, action: "SEO_SETTINGS_UPDATE", entity: "Settings", ipAddress: ip, after: toJson(Object.fromEntries(writes)) } }),
    ]);
    return this.getSettings();
  }

  async sitemapData() {
    const now = new Date();
    const [products, categories, blog, pages] = await Promise.all([
      this.prisma.product.findMany({ where: { isActive: true }, select: { slug: true, updatedAt: true, isFeatured: true }, orderBy: { updatedAt: "desc" } }),
      this.prisma.productCategory.findMany({ where: { isActive: true }, select: { slug: true, updatedAt: true } }),
      this.prisma.blogPost.findMany({ where: { status: "PUBLISHED" }, select: { slug: true, updatedAt: true }, orderBy: { publishedAt: "desc" } }),
      this.prisma.cmsPage.findMany({
        where: { status: "PUBLISHED", noindex: false, OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
        select: { slug: true, updatedAt: true },
      }),
    ]);
    return {
      products: products.map((p) => ({ slug: p.slug, updatedAt: p.updatedAt, priority: p.isFeatured ? 0.8 : 0.7 })),
      categories: categories.map((c) => ({ slug: c.slug, updatedAt: c.updatedAt })),
      blog: blog.map((b) => ({ slug: b.slug, updatedAt: b.updatedAt })),
      pages: pages.map((p) => ({ slug: p.slug, updatedAt: p.updatedAt })),
      staticPages: STATIC_PAGES,
    };
  }

  async updateProductSeo(id: string, dto: ProductSeoDto) {
    if (dto.canonicalUrl && !isHttpUrl(dto.canonicalUrl)) throw new BadRequestException("canonicalUrl must be a valid http(s) URL");
    const { faqItems, ...rest } = dto;
    try {
      return await this.prisma.product.update({
        where: { id },
        data: { ...rest, ...(faqItems !== undefined ? { faqItems: faqItems as unknown as Prisma.InputJsonValue } : {}) },
        select: { id: true, slug: true, metaTitle: true, metaDescription: true, metaKeywords: true, ogImage: true, canonicalUrl: true, faqItems: true },
      });
    } catch (e) { throw this.notFound(e, "Product"); }
  }

  async updateCategorySeo(id: string, dto: CategorySeoDto) {
    const { faqItems, ...rest } = dto;
    try {
      return await this.prisma.productCategory.update({
        where: { id },
        data: { ...rest, ...(faqItems !== undefined ? { faqItems: faqItems as unknown as Prisma.InputJsonValue } : {}) },
        select: { id: true, slug: true, metaTitle: true, metaDescription: true, ogImage: true, faqItems: true },
      });
    } catch (e) { throw this.notFound(e, "Category"); }
  }

  private notFound(e: unknown, what: string) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") return new NotFoundException(`${what} not found`);
    return e;
  }
}
