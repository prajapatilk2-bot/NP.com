import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "crypto";
import { Prisma, PrismaClient, CmsPageStatus } from "@nutropact/database";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { toJson } from "../../common/utils/json.util";
import { sanitizeHtml } from "../../common/security/sanitize.util";
import { validateBlocksSafe, type Block } from "@nutropact/blocks";
import { LinkTargetSchema, type LinkTarget } from "@nutropact/blocks";
import type { CmsListQueryDto, ContactMessageDto, ContactMessageListQueryDto, CreateBannerDto, CreatePageDto, CreatePageTemplateDto, MenuLocation, UpdateBannerDto, UpdateMenuDto, UpdatePageDto, UpdatePageTemplateDto } from "./dto/cms.dto";
import type { AuthUser } from "../../common/types/auth-user";

export const HOMEPAGE_SLUG = "homepage";
const HOMEPAGE_FEATURED_COUNT = 8;
const MAX_REVISIONS_PER_PAGE = 30;

// Slugs that may not be used for a page (system routes). Kept in sync with RESERVED_PAGE_SLUGS in the DTO.
const RESERVED_SLUGS = new Set([
  "admin", "api", "shop", "cart", "checkout", "account", "p", "preview", "faqs", "login",
  "register", "forgot-password", "reset-password", "verify-email", "verify-phone", "track-order",
  "search", "products", "categories", "blog", "sitemap", "robots", "security-policy",
]);

@Injectable()
export class CmsService {
  constructor(private readonly prisma: PrismaClient) {}

  // ── public: legacy /cms/pages/:slug (isPublished) ─────────────────────────

  async publicPage(slug: string) {
    const page = await this.prisma.cmsPage.findFirst({ where: { slug, isPublished: true } });
    if (!page) throw new NotFoundException("Page not found");
    return page;
  }

  // ── public: /public/pages/:slug (status + publishAt) ──────────────────────

  async publicPageBySlug(slug: string) {
    const now = new Date();
    const page = await this.prisma.cmsPage.findFirst({
      where: {
        slug,
        status: "PUBLISHED",
        OR: [{ publishAt: null }, { publishAt: { lte: now } }],
      },
    });
    if (!page) throw new NotFoundException("Page not found");
    return this.preparePage(page);
  }

  // ── preview token (signed, 10 min, admin only) ────────────────────────────

  generatePagePreviewToken(pageId: string): string {
    const secret = process.env["STAFF_PREVIEW_SECRET"] ?? "";
    const ts = Date.now().toString();
    const mac = createHmac("sha256", secret).update(`page-preview:${pageId}:${ts}`).digest("hex");
    return `${pageId}:${ts}:${mac}`;
  }

  async findPageByPreviewToken(token: string) {
    const parts = token.split(":");
    if (parts.length !== 3) throw new UnauthorizedException("Invalid preview token");
    const [pageId, ts, mac] = parts as [string, string, string];
    const secret = process.env["STAFF_PREVIEW_SECRET"] ?? "";
    const age = Date.now() - Number(ts);
    if (!Number.isFinite(age) || age < 0 || age > 10 * 60 * 1000) throw new UnauthorizedException("Preview token expired");
    const expected = createHmac("sha256", secret).update(`page-preview:${pageId}:${ts}`).digest("hex");
    const valid = mac.length === expected.length && timingSafeEqual(Buffer.from(mac), Buffer.from(expected));
    if (!valid) throw new UnauthorizedException("Invalid preview token");
    const page = await this.prisma.cmsPage.findUnique({ where: { id: pageId } });
    if (!page) throw new NotFoundException("Page not found");
    return this.preparePage(page);
  }

  /** Parse + sanitize blocks, resolve media refs and attach a media map for the storefront renderer. */
  async preparePage(page: any) {
    const blocks = this.sanitizeAndValidateBlocks(page.blocks ?? [], false);
    const media = await this.mediaMapForBlocks(blocks);
    return { ...page, blocks, media };
  }

  // ── private: block validation & sanitisation ──────────────────────────────

  /** Validate blocks against BlockSchema and sanitise richText/html at write time. `strict` rejects embed URLs not on the allow-list. */
  private sanitizeAndValidateBlocks(raw: unknown, strict = true): Block[] {
    const result = validateBlocksSafe(raw);
    if (!result.success) {
      const issues = (result.error as { issues?: Array<{ path: (string | number)[]; message: string }> }).issues ?? [];
      throw new BadRequestException(`Invalid blocks: ${issues.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ")}`);
    }
    return this.sanitizeBlockHtml(result.data, strict);
  }

  /** Sanitise HTML fields in richText/html blocks and validate embed hosts. */
  private sanitizeBlockHtml(blocks: Block[], strict: boolean): Block[] {
    return blocks.map((block) => {
      const b = block as Record<string, unknown>;
      const props = b["props"] as Record<string, unknown> | undefined;
      if (!props) return block;
      if (block.type === "richText" && typeof props["html"] === "string") {
        return { ...b, props: { ...props, html: sanitizeHtml(props["html"]) } };
      }
      if (block.type === "html" && typeof props["html"] === "string") {
        return { ...b, props: { ...props, html: sanitizeHtml(props["html"]) } };
      }
      if (strict && block.type === "embed" && typeof props["url"] === "string") {
        try {
          const u = new URL(props["url"] as string);
          if (u.protocol !== "https:" && u.protocol !== "http:") throw new BadRequestException("embed url must use http(s)");
          const hostOk = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "vimeo.com", "player.vimeo.com", "maps.google.com", "www.google.com", "goo.gl/maps"].includes(u.hostname);
          if (!hostOk) throw new BadRequestException("embed host not allowed");
        } catch (e) {
          if (e instanceof BadRequestException) throw e;
          throw new BadRequestException("invalid embed url");
        }
      }
      return block;
    }) as Block[];
  }

  /** Collect every mediaId referenced by blocks (recursively, nested items included). */
  private collectBlockMediaRefs(blocks: unknown[]): string[] {
    const refs = new Set<string>();
    const walk = (v: unknown) => {
      if (typeof v === "string") return;
      if (Array.isArray(v)) { v.forEach(walk); return; }
      if (v && typeof v === "object") {
        for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
          if (k === "mediaId" && typeof x === "string") refs.add(x);
          else walk(x);
        }
      }
    };
    walk(blocks);
    return [...refs];
  }

  private async mediaMapForBlocks(blocks: Block[]): Promise<Record<string, any>> {
    const refs = this.collectBlockMediaRefs(blocks as unknown[]);
    if (!refs.length) return {};
    const media = await this.prisma.media.findMany({ where: { id: { in: refs } } });
    const map: Record<string, any> = {};
    for (const m of media) {
      map[m.id] = {
        id: m.id, kind: m.kind, source: m.source, url: m.url, mimeType: m.mimeType,
        width: m.width, height: m.height, blurDataUrl: m.blurDataUrl, alt: m.alt,
        focalX: m.focalX, focalY: m.focalY, variants: m.variants, posterUrl: m.posterUrl,
      };
    }
    return map;
  }

  // ── private: slug guards ──────────────────────────────────────────────────

  private async assertSlugAvailable(slug: string, excludeId?: string) {
    if (RESERVED_SLUGS.has(slug)) throw new BadRequestException(`Slug "${slug}" is reserved`);
    // Cannot clash with product or category routes.
    const [product, category] = await Promise.all([
      this.prisma.product.findFirst({ where: { slug }, select: { id: true } }),
      this.prisma.productCategory.findFirst({ where: { slug }, select: { id: true } }),
    ]);
    if (product) throw new BadRequestException(`Slug "${slug}" clashes with a product route`);
    if (category) throw new BadRequestException(`Slug "${slug}" clashes with a category route`);
    const existing = await this.prisma.cmsPage.findFirst({ where: { slug, ...(excludeId ? { NOT: { id: excludeId } } : {}) }, select: { id: true } });
    if (existing) throw new BadRequestException(`Slug "${slug}" is already in use`);
  }

  // ── admin: pages ──────────────────────────────────────────────────────────

  async listPages(q: CmsListQueryDto) {
    const where: Prisma.CmsPageWhereInput = q.search
      ? { OR: [{ title: { contains: q.search, mode: "insensitive" } }, { slug: { contains: q.search, mode: "insensitive" } }] }
      : {};
    if (q.status) where.status = q.status as any;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.cmsPage.findMany({ where, ...skipTake(q), orderBy: { updatedAt: "desc" } }),
      this.prisma.cmsPage.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  async getPage(id: string) {
    const page = await this.prisma.cmsPage.findUnique({ where: { id } });
    if (!page) throw new NotFoundException("Page not found");
    return page;
  }

  /** Extract LinkTarget references from any value (blocks, banner linkUrl, menu items, etc.) and write LinkUsage rows. */
  private async writeLinkUsage(sourceType: string, sourceId: string, value: unknown) {
    const targets: { targetType: string; targetId: string; sourceField: string }[] = [];
    const walk = (v: unknown, field: string) => {
      if (v && typeof v === "object") {
        if (Array.isArray(v)) {
          v.forEach((item, i) => walk(item, `${field}[${i}]`));
          return;
        }
        // Check if this is a LinkTarget object
        if ((v as { type?: string }).type && ["page", "product", "category", "collection", "faq"].includes((v as { type: string }).type)) {
          const lt = v as { type: string; pageId?: string; productId?: string; categoryId?: string; collectionId?: string; faqId?: string };
          const targetId = lt.pageId ?? lt.productId ?? lt.categoryId ?? lt.collectionId ?? lt.faqId;
          if (targetId) targets.push({ targetType: lt.type, targetId, sourceField: field });
        }
        for (const [k, x] of Object.entries(v as Record<string, unknown>)) walk(x, `${field}.${k}`);
      }
    };
    walk(value, "value");

    if (targets.length === 0) return;
    // Delete old LinkUsage for this source, then create new ones
    await this.prisma.linkUsage.deleteMany({ where: { sourceType, sourceId } });
    await this.prisma.linkUsage.createMany({
      data: targets.map((t) => ({ targetType: t.targetType as any, targetId: t.targetId, sourceType, sourceId, sourceField: t.sourceField })),
    });
  }

  async createPage(dto: CreatePageDto, actorId?: string) {
    await this.assertSlugAvailable(dto.slug);
    const blocks = this.sanitizeAndValidateBlocks(dto.blocks ?? dto.sections ?? [], true);
    const now = new Date();
    let publishAt: Date | null = null;
    let isPublished = false;
    let status: CmsPageStatus = "DRAFT";
    if (dto.status) status = dto.status as CmsPageStatus;
    else if (dto.isPublished) { status = "PUBLISHED"; isPublished = true; publishAt = now; }
    if (dto.publishAt) { status = "SCHEDULED"; publishAt = dto.publishAt; isPublished = false; }
    if (status === "PUBLISHED" && dto.publishAt) publishAt = dto.publishAt;
    const page = await this.prisma.cmsPage.create({
      data: {
        slug: dto.slug, title: dto.title, status, publishAt, isPublished,
        publishedAt: status === "PUBLISHED" ? (dto.publishedAt ?? now) : null,
        metaTitle: dto.metaTitle, metaDescription: dto.metaDescription,
        blocks: toJson(blocks), sections: toJson(dto.sections ?? []),
        seoTitle: dto.seoTitle, seoDescription: dto.seoDescription, ogImageMediaId: dto.ogImageMediaId ?? null,
        noindex: dto.noindex ?? false, showHeader: dto.showHeader ?? true, showFooter: dto.showFooter ?? true,
        layout: dto.layout ?? "contained", version: 1,
      },
    });
    await this.prisma.cmsPageRevision.create({
      data: { pageId: page.id, blocks: toJson(blocks), createdBy: actorId ?? undefined },
    });
    await this.pruneRevisions(page.id);
    // Write LinkUsage for blocks that reference pages/products/categories
    await this.writeLinkUsage("page", page.id, blocks);
    return { ...page, blocks };
  }

  async updatePage(id: string, dto: UpdatePageDto, actorId?: string) {
    const current = await this.prisma.cmsPage.findUnique({ where: { id } });
    if (!current) throw new NotFoundException("Page not found");
    if (dto.slug && dto.slug !== current.slug) await this.assertSlugAvailable(dto.slug, id);
    const blocks = dto.blocks !== undefined ? this.sanitizeAndValidateBlocks(dto.blocks, true) : undefined;
    const now = new Date();
    let status = current.status;
    let publishAt = current.publishAt;
    let isPublished = current.isPublished;
    let publishedAt = current.publishedAt;
    if (dto.status) status = dto.status as CmsPageStatus;
    if (dto.isPublished !== undefined) { isPublished = dto.isPublished; status = dto.isPublished ? "PUBLISHED" : "DRAFT"; }
    if (dto.publishAt !== undefined) { publishAt = dto.publishAt; if (publishAt) status = "SCHEDULED"; }
    if (status === "PUBLISHED" && !publishAt) publishAt = now;
    if (status === "PUBLISHED" && isPublished && !publishedAt) publishedAt = now;
    if (status !== "PUBLISHED") publishedAt = null;
    const data: any = {
      ...(dto.title !== undefined ? { title: dto.title } : {}),
      ...(dto.slug !== undefined ? { slug: dto.slug } : {}),
      ...(dto.status !== undefined ? { status } : {}),
      ...(dto.isPublished !== undefined ? { isPublished } : {}),
      ...(publishAt !== undefined ? { publishAt } : {}),
      ...(publishedAt !== undefined ? { publishedAt } : {}),
      ...(dto.metaTitle !== undefined ? { metaTitle: dto.metaTitle } : {}),
      ...(dto.metaDescription !== undefined ? { metaDescription: dto.metaDescription } : {}),
      ...(blocks !== undefined ? { blocks: toJson(blocks) } : {}),
      ...(dto.sections !== undefined ? { sections: toJson(dto.sections) } : {}),
      ...(dto.seoTitle !== undefined ? { seoTitle: dto.seoTitle } : {}),
      ...(dto.seoDescription !== undefined ? { seoDescription: dto.seoDescription } : {}),
      ...(dto.ogImageMediaId !== undefined ? { ogImageMediaId: dto.ogImageMediaId } : {}),
      ...(dto.noindex !== undefined ? { noindex: dto.noindex } : {}),
      ...(dto.showHeader !== undefined ? { showHeader: dto.showHeader } : {}),
      ...(dto.showFooter !== undefined ? { showFooter: dto.showFooter } : {}),
      ...(dto.layout !== undefined ? { layout: dto.layout } : {}),
      version: current.version + 1,
    };
    const page = await this.prisma.cmsPage.update({ where: { id }, data });
    if (blocks !== undefined) {
      await this.prisma.cmsPageRevision.create({ data: { pageId: id, blocks: toJson(blocks), createdBy: actorId ?? undefined } });
      await this.pruneRevisions(id);
      // Write LinkUsage for blocks that reference pages/products/categories
      await this.writeLinkUsage("page", id, blocks);
    }
    return { ...page, blocks: blocks ?? current.blocks };
  }

  async publishPage(id: string, actorId?: string) {
    const page = await this.prisma.cmsPage.findUnique({ where: { id } });
    if (!page) throw new NotFoundException("Page not found");
    const now = new Date();
    const updated = await this.prisma.cmsPage.update({
      where: { id },
      data: { status: "PUBLISHED", isPublished: true, publishAt: page.publishAt ?? now, publishedAt: page.publishedAt ?? now, version: page.version + 1 },
    });
    await this.prisma.cmsPageRevision.create({ data: { pageId: id, blocks: toJson(page.blocks), createdBy: actorId ?? undefined } });
    await this.pruneRevisions(id);
    return updated;
  }

  async unpublishPage(id: string, actorId?: string) {
    const page = await this.prisma.cmsPage.findUnique({ where: { id } });
    if (!page) throw new NotFoundException("Page not found");
    const updated = await this.prisma.cmsPage.update({
      where: { id },
      data: { status: "DRAFT", isPublished: false, publishedAt: null, version: page.version + 1 },
    });
    await this.prisma.cmsPageRevision.create({ data: { pageId: id, blocks: toJson(page.blocks), createdBy: actorId ?? undefined } });
    await this.pruneRevisions(id);
    return updated;
  }

  async duplicatePage(id: string, actorId?: string) {
    const page = await this.prisma.cmsPage.findUnique({ where: { id } });
    if (!page) throw new NotFoundException("Page not found");
    const base = `${page.slug}-copy`;
    let slug = base;
    let i = 2;
    while (await this.prisma.cmsPage.findFirst({ where: { slug }, select: { id: true } })) { slug = `${base}-${i}`; i++; }
    const blocks = this.sanitizeAndValidateBlocks(page.blocks ?? [], false);
    const copy = await this.prisma.cmsPage.create({
      data: {
        slug, title: `${page.title} (copy)`, status: "DRAFT", publishAt: null, isPublished: false, publishedAt: null,
        metaTitle: page.metaTitle, metaDescription: page.metaDescription,
        blocks: toJson(blocks), sections: toJson(page.sections ?? []),
        seoTitle: page.seoTitle, seoDescription: page.seoDescription, ogImageMediaId: page.ogImageMediaId,
        noindex: page.noindex, showHeader: page.showHeader, showFooter: page.showFooter, layout: page.layout, version: 1,
      },
    });
    await this.prisma.cmsPageRevision.create({ data: { pageId: copy.id, blocks: toJson(blocks), createdBy: actorId ?? undefined } });
    return copy;
  }

  async deletePage(id: string) {
    const page = await this.prisma.cmsPage.findUnique({ where: { id } });
    if (!page) throw new NotFoundException("Page not found");
    if (page.isHomepage) throw new BadRequestException("Cannot delete the homepage — unset it as homepage first.");
    const pageUrl = `/p/${page.slug}`;
    // Blocked when linked: menus referencing the page URL or pageId, banners linking to it,
    // or blocks referencing the page by pageId.
    const [menus, banners, blocks] = await Promise.all([
      this.prisma.navigationMenu.findMany({
        where: {
          OR: [
            { items: { path: ["$**"], string_contains: pageUrl } },
            { items: { path: ["$**"], string_contains: `"pageId":"${page.id}"` } },
          ],
        },
        select: { id: true, location: true, name: true },
      }),
      this.prisma.banner.findMany({
        where: {
          OR: [
            { linkUrl: pageUrl },
            { linkUrl: { contains: `"pageId":"${page.id}"` } },
          ],
        },
        select: { id: true, name: true },
      }),
      this.prisma.linkUsage.findMany({
        where: { targetType: "page", targetId: page.id },
        select: { sourceType: true, sourceId: true, sourceField: true },
      }),
    ]);
    const places: string[] = [];
    for (const m of menus) places.push(`menu "${m.name}" (${m.location})`);
    for (const b of banners) places.push(`banner "${b.name}"`);
    for (const lu of blocks) {
      const label = lu.sourceType === "page" ? "page" : lu.sourceType;
      places.push(`${label} "${lu.sourceId}" (field ${lu.sourceField})`);
    }
    if (places.length) {
      throw new BadRequestException(`Page is still referenced by ${places.join(", ")} — remove those links before deleting.`);
    }
    await this.prisma.cmsPageRevision.deleteMany({ where: { pageId: id } });
    await this.prisma.cmsPage.delete({ where: { id } });
    return { id, deleted: true };
  }

  /** Where-used: all places that link to a given target (page, product, category, collection, faq). */
  async whereUsed(targetType: string, targetId: string) {
    const [menus, banners, blocks] = await Promise.all([
      this.prisma.navigationMenu.findMany({
        where: {
          OR: [
            { items: { path: ["$**"], string_contains: `"${targetType}Id":"${targetId}"` } },
            { items: { path: ["$**"], string_contains: `"${targetType}"` } },
          ],
        },
        select: { id: true, location: true, name: true },
      }),
      this.prisma.banner.findMany({
        where: {
          OR: [
            { linkUrl: { contains: `"${targetType}Id":"${targetId}"` } },
          ],
        },
        select: { id: true, name: true },
      }),
      this.prisma.linkUsage.findMany({
        where: { targetType, targetId },
        select: { sourceType: true, sourceId: true, sourceField: true },
      }),
    ]);
    return {
      menus: menus.map((m) => ({ type: "menu", id: m.id, name: m.name, location: m.location })),
      banners: banners.map((b) => ({ type: "banner", id: b.id, name: b.name })),
      blocks: blocks.map((b) => ({ type: b.sourceType, id: b.sourceId, field: b.sourceField })),
    };
  }

  // ── admin: revisions ──────────────────────────────────────────────────────

  async listRevisions(pageId: string) {
    const page = await this.prisma.cmsPage.findUnique({ where: { id: pageId }, select: { id: true } });
    if (!page) throw new NotFoundException("Page not found");
    return this.prisma.cmsPageRevision.findMany({ where: { pageId }, orderBy: { createdAt: "desc" }, take: MAX_REVISIONS_PER_PAGE });
  }

  async restoreRevision(pageId: string, revisionId: string, actorId?: string) {
    const page = await this.prisma.cmsPage.findUnique({ where: { id: pageId } });
    if (!page) throw new NotFoundException("Page not found");
    const rev = await this.prisma.cmsPageRevision.findFirst({ where: { id: revisionId, pageId } });
    if (!rev) throw new NotFoundException("Revision not found");
    const blocks = this.sanitizeAndValidateBlocks(rev.blocks, false);
    const updated = await this.prisma.cmsPage.update({
      where: { id: pageId },
      data: { blocks: toJson(blocks), version: page.version + 1 },
    });
    await this.prisma.cmsPageRevision.create({ data: { pageId, blocks: toJson(blocks), createdBy: actorId ?? undefined } });
    await this.pruneRevisions(pageId);
    return { ...updated, blocks };
  }

  private async pruneRevisions(pageId: string) {
    const revs = await this.prisma.cmsPageRevision.findMany({ where: { pageId }, orderBy: { createdAt: "desc" } });
    if (revs.length > MAX_REVISIONS_PER_PAGE) {
      const toDelete = revs.slice(MAX_REVISIONS_PER_PAGE).map((r) => r.id);
      await this.prisma.cmsPageRevision.deleteMany({ where: { id: { in: toDelete } } });
    }
  }

  // ── admin: templates ──────────────────────────────────────────────────────

  async listTemplates() {
    return this.prisma.cmsPageTemplate.findMany({ orderBy: { createdAt: "desc" } });
  }

  async createTemplate(dto: CreatePageTemplateDto) {
    const blocks = this.sanitizeAndValidateBlocks(dto.blocks ?? [], false);
    return this.prisma.cmsPageTemplate.create({ data: { name: dto.name, blocks: toJson(blocks) } });
  }

  async getTemplate(id: string) {
    const t = await this.prisma.cmsPageTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException("Template not found");
    return t;
  }

  async updateTemplate(id: string, dto: UpdatePageTemplateDto) {
    const t = await this.prisma.cmsPageTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException("Template not found");
    const data: any = { ...(dto.name !== undefined ? { name: dto.name } : {}) };
    if (dto.blocks !== undefined) {
      const blocks = this.sanitizeAndValidateBlocks(dto.blocks, false);
      data.blocks = toJson(blocks);
    }
    return this.prisma.cmsPageTemplate.update({ where: { id }, data });
  }

  async deleteTemplate(id: string) {
    const t = await this.prisma.cmsPageTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException("Template not found");
    await this.prisma.cmsPageTemplate.delete({ where: { id } });
    return { id, deleted: true };
  }

  // ── contact form (rate-limited by CONTACT tier in IpSecurityGuard) ────────

  async createContactMessage(dto: ContactMessageDto, ip: string) {
    if (dto.website && dto.website.trim()) throw new BadRequestException("Spam detected");
    return this.prisma.contactMessage.create({ data: { name: dto.name, email: dto.email, message: dto.message } });
  }

  async listContactMessages(q: ContactMessageListQueryDto) {
    const where: Prisma.ContactMessageWhereInput = {};
    if (q.isRead !== undefined) where.isRead = q.isRead;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.contactMessage.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" } }),
      this.prisma.contactMessage.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  // ── existing: banners / menus (unchanged) ─────────────────────────────────

  private activeBannerWhere(now = new Date()): Prisma.BannerWhereInput {
    return {
      isActive: true,
      AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gte: now } }] }],
    };
  }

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
    return { ...menu, items: await this.resolveMenuItems(menu.items as unknown[]) };
  }

  /** Resolve LinkTarget items to resolved URLs for the storefront. Unresolvable targets
   * (deleted/unpublished) resolve to null — the storefront renders them as plain text. */
  async resolveMenuItems(items: unknown[]): Promise<unknown[]> {
    if (!Array.isArray(items)) return items;
    const linkTargets: { item: Record<string, unknown>; target: LinkTarget }[] = [];
    for (const item of items) {
      const it = item as Record<string, unknown>;
      const linkTarget = it.href;
      if (!linkTarget || typeof linkTarget !== "object") continue;
      const result = LinkTargetSchema.safeParse(linkTarget);
      if (!result.success) continue;
      linkTargets.push({ item: it, target: result.data });
    }
    if (linkTargets.length === 0) return items;

    // Batch-fetch all referenced entities to avoid N+1 queries
    const pageIds = linkTargets
      .filter((t): t is { item: Record<string, unknown>; target: Extract<LinkTarget, { type: "page" }> } => t.target.type === "page")
      .map((t) => t.target.pageId);
    const productIds = linkTargets
      .filter((t): t is { item: Record<string, unknown>; target: Extract<LinkTarget, { type: "product" }> } => t.target.type === "product")
      .map((t) => t.target.productId);
    const categoryIds = linkTargets
      .filter((t): t is { item: Record<string, unknown>; target: Extract<LinkTarget, { type: "category" }> } => t.target.type === "category")
      .map((t) => t.target.categoryId);
    const collectionIds = linkTargets
      .filter((t): t is { item: Record<string, unknown>; target: Extract<LinkTarget, { type: "collection" }> } => t.target.type === "collection")
      .map((t) => t.target.collectionId);

    const [pages, products, categories] = await Promise.all([
      pageIds.length
        ? this.prisma.cmsPage.findMany({
            where: {
              id: { in: pageIds },
              status: "PUBLISHED",
              OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }],
            },
            select: { id: true, slug: true },
          })
        : [],
      productIds.length
        ? this.prisma.product.findMany({
            where: { id: { in: productIds }, isActive: true },
            select: { id: true, slug: true },
          })
        : [],
      categoryIds.length
        ? this.prisma.productCategory.findMany({
            where: { id: { in: categoryIds }, isActive: true },
            select: { id: true, slug: true },
          })
        : [],
    ]);

    const pageMap = Object.fromEntries(pages.map((p: { id: string; slug: string }) => [p.id, p]));
    const productMap = Object.fromEntries(products.map((p: { id: string; slug: string }) => [p.id, p]));
    const categoryMap = Object.fromEntries(categories.map((c: { id: string; slug: string }) => [c.id, c]));
    // collectionMap is empty for now — collections are Phase 3c
    const collectionMap: Record<string, { id: string; slug: string }> = {};

    return items.map((item) => {
      const it = item as Record<string, unknown>;
      const linkTarget = it.href;
      if (!linkTarget || typeof linkTarget !== "object") return it;
      const result = LinkTargetSchema.safeParse(linkTarget);
      if (!result.success) return it;
      const resolved = this.resolveLink(result.data, pageMap, productMap, categoryMap, collectionMap);
      return { ...it, href: resolved, linkResolved: resolved !== null };
    });
  }

  /** Resolve a single LinkTarget to a URL using pre-fetched maps. Returns null if the target
   * is deleted/unpublished — the storefront should render as plain text or hide. */
  private resolveLink(
    target: LinkTarget,
    pageMap: Record<string, { id: string; slug: string }>,
    productMap: Record<string, { id: string; slug: string }>,
    categoryMap: Record<string, { id: string; slug: string }>,
    collectionMap: Record<string, { id: string; slug: string }>,
  ): string | null {
    switch (target.type) {
      case "page": {
        const page = pageMap[target.pageId];
        return page ? `/p/${page.slug}` : null;
      }
      case "product": {
        const product = productMap[target.productId];
        return product ? `/products/${product.slug}` : null;
      }
      case "category": {
        const category = categoryMap[target.categoryId];
        return category ? `/shop/${category.slug}` : null;
      }
      case "collection": {
        const collection = collectionMap[target.collectionId];
        return collection ? `/collections/${collection.slug}` : null;
      }
      case "faq": {
        return `#faq-${target.faqId}`;
      }
      case "url": {
        return target.url;
      }
      case "phone": {
        return `tel:${target.value}`;
      }
      case "email": {
        return `mailto:${target.value}`;
      }
      case "whatsapp": {
        return `https://wa.me/${target.value}`;
      }
      case "anchor": {
        return `#${target.anchor}`;
      }
      default:
        return null;
    }
  }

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
      this.prisma.cmsPage.findFirst({ where: { isHomepage: true, status: "PUBLISHED", OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }] } }),
    ]);
    return {
      banners,
      featuredProducts: featured.map(({ variants, ...p }) => ({ ...p, price: variants[0]?.price ?? null, comparePrice: variants[0]?.comparePrice ?? null })),
      sections: page?.blocks ?? page?.sections ?? [],
      page: page ? { title: page.title, metaTitle: page.metaTitle, metaDescription: page.metaDescription } : null,
    };
  }

  /** Designate a page as the homepage. Only one page can be the homepage at a time. */
  async setHomepage(pageId: string, actorId?: string) {
    // Unset any existing homepage
    await this.prisma.cmsPage.updateMany({ where: { isHomepage: true }, data: { isHomepage: false } });
    const page = await this.prisma.cmsPage.update({ where: { id: pageId }, data: { isHomepage: true } });
    return page;
  }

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
    const { linkUrl, ...bannerData } = dto;
    const banner = await this.prisma.banner.create({ data: { ...(bannerData as any), ...(linkUrl !== undefined ? { linkUrl: typeof linkUrl === "string" ? linkUrl : JSON.stringify(linkUrl) } : {}) } });
    // Write LinkUsage for banner link target
    if (linkUrl && typeof linkUrl === "object") {
      await this.writeLinkUsage("banner", banner.id, linkUrl);
    }
    return banner;
  }

  async updateBanner(id: string, dto: UpdateBannerDto) {
    const current = await this.prisma.banner.findUnique({ where: { id } });
    if (!current) throw new NotFoundException("Banner not found");
    this.assertSchedule(dto.startsAt ?? current.startsAt ?? undefined, dto.endsAt ?? current.endsAt ?? undefined);
    await this.assertSegment(dto.targetSegmentId);
    const { linkUrl, ...bannerData } = dto;
    const banner = await this.prisma.banner.update({ where: { id }, data: { ...(bannerData as any), ...(linkUrl !== undefined ? { linkUrl: typeof linkUrl === "string" ? linkUrl : JSON.stringify(linkUrl) } : {}) } });
    // Write LinkUsage for banner link target
    if (linkUrl && typeof linkUrl === "object") {
      await this.writeLinkUsage("banner", id, linkUrl);
    } else {
      // Remove old LinkUsage for this banner if linkUrl is no longer a LinkTarget
      await this.prisma.linkUsage.deleteMany({ where: { sourceType: "banner", sourceId: id } });
    }
    return banner;
  }

  async deleteBanner(id: string) {
    await this.prisma.banner.delete({ where: { id } });
    return { id, deleted: true };
  }

  listMenus() {
    return this.prisma.navigationMenu.findMany({ orderBy: { location: "asc" } });
  }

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
    // Validate and resolve LinkTarget items
    const items = dto.items as unknown[];
    const linkUsages: { targetType: string; targetId: string }[] = [];
    for (const item of items) {
      const it = item as Record<string, unknown>;
      const linkTarget = it.href;
      if (!linkTarget || typeof linkTarget !== "object") continue;
      const result = LinkTargetSchema.safeParse(linkTarget);
      if (!result.success) continue;
      const lt = result.data;
      if (lt.type === "page") linkUsages.push({ targetType: "page", targetId: lt.pageId });
      else if (lt.type === "product") linkUsages.push({ targetType: "product", targetId: lt.productId });
      else if (lt.type === "category") linkUsages.push({ targetType: "category", targetId: lt.categoryId });
      else if (lt.type === "collection") linkUsages.push({ targetType: "collection", targetId: lt.collectionId });
    }
    return this.prisma.$transaction([
      // Delete old LinkUsage records for this menu location
      this.prisma.linkUsage.deleteMany({ where: { sourceType: "menu", sourceId: location } }),
      // Create new LinkUsage records
      ...linkUsages.map((lu) =>
        this.prisma.linkUsage.create({
          data: { targetType: lu.targetType, targetId: lu.targetId, sourceType: "menu", sourceId: location, sourceField: "items.href" },
        }),
      ),
      this.prisma.navigationMenu.upsert({
        where: { location },
        update: { items: toJson(dto.items), ...(dto.config !== undefined ? { config: toJson(dto.config) } : {}), ...(dto.name ? { name: dto.name } : {}), ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}) },
        create: { location, name: dto.name ?? location.charAt(0).toUpperCase() + location.slice(1), items: toJson(dto.items), config: toJson(dto.config ?? {}), isActive: dto.isActive ?? true },
      }),
    ]);
  }

  private assertSchedule(startsAt?: Date, endsAt?: Date) {
    if (startsAt && endsAt && endsAt <= startsAt) throw new BadRequestException("endsAt must be after startsAt");
  }
}
