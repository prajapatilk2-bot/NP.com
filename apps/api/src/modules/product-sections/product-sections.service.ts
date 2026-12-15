import { createHmac, timingSafeEqual } from "crypto";
import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import { validateBlocksSafe } from "@nutropact/blocks";
import { sanitizeHtml } from "../../common/security/sanitize.util";
import { mediaMapForBlocks, normalizeBlockMedia, resolveMediaRefs, toPublicMedia, type PublicMedia } from "./block-media";
import { collectMediaRefs } from "@nutropact/blocks";
import type { CopySectionsDto, CreateTemplateDto, ReorderSectionsDto, UpsertSectionDto } from "./dto/product-section.dto";

const toJson = (v: unknown): Prisma.InputJsonValue => v as Prisma.InputJsonValue;

const NOW = () => new Date();

function assertProduct(id: string | null | undefined): asserts id is string {
  if (!id) throw new NotFoundException("Product not found");
}

@Injectable()
export class ProductSectionsService {
  constructor(private readonly prisma: PrismaClient) {}

  // ─── Sections ──────────────────────────────────────────────────────────────

  async listAdmin(productId: string) {
    await this.requireProduct(productId);
    return this.prisma.productSection.findMany({
      where: { productId },
      orderBy: { sortOrder: "asc" },
    });
  }

  /** Public: only published, visible, and within schedule */
  async listPublic(productId: string) {
    const now = NOW();
    const sections = await this.prisma.productSection.findMany({
      where: {
        productId,
        isVisible: true,
        draftOf: null,
        OR: [{ publishAt: null }, { publishAt: { lte: now } }],
        AND: [{ OR: [{ unpublishAt: null }, { unpublishAt: { gt: now } }] }],
      },
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        title: true,
        subtitle: true,
        anchorSlug: true,
        sortOrder: true,
        visibleOn: true,
        bgColor: true,
        layout: true,
        blocks: true,
      },
    });
    return this.withMedia(sections);
  }

  async createSection(productId: string, dto: UpsertSectionDto) {
    await this.requireProduct(productId);
    const blocks = await this.validateBlocks(dto.blocks ?? []);
    const count = await this.prisma.productSection.count({ where: { productId } });
    return this.prisma.productSection.create({
      data: {
        productId,
        title: dto.title,
        subtitle: dto.subtitle,
        anchorSlug: dto.anchorSlug,
        sortOrder: dto.sortOrder ?? count,
        isVisible: dto.isVisible ?? true,
        visibleOn: toJson(dto.visibleOn ?? { mobile: true, tablet: true, desktop: true }),
        bgColor: dto.bgColor,
        layout: dto.layout ?? "full",
        blocks: toJson(blocks),
        publishAt: dto.publishAt ? new Date(dto.publishAt) : null,
        unpublishAt: dto.unpublishAt ? new Date(dto.unpublishAt) : null,
      },
    });
  }

  async updateSection(productId: string, sectionId: string, dto: UpsertSectionDto) {
    const section = await this.requireSection(productId, sectionId);
    const blocks = dto.blocks !== undefined ? await this.validateBlocks(dto.blocks) : undefined;
    return this.prisma.productSection.update({
      where: { id: section.id },
      data: {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.subtitle !== undefined && { subtitle: dto.subtitle }),
        ...(dto.anchorSlug !== undefined && { anchorSlug: dto.anchorSlug }),
        ...(dto.sortOrder !== undefined && { sortOrder: dto.sortOrder }),
        ...(dto.isVisible !== undefined && { isVisible: dto.isVisible }),
        ...(dto.visibleOn !== undefined && { visibleOn: toJson(dto.visibleOn) }),
        ...(dto.bgColor !== undefined && { bgColor: dto.bgColor }),
        ...(dto.layout !== undefined && { layout: dto.layout }),
        ...(blocks !== undefined && { blocks: toJson(blocks) }),
        ...(dto.publishAt !== undefined && { publishAt: dto.publishAt ? new Date(dto.publishAt) : null }),
        ...(dto.unpublishAt !== undefined && { unpublishAt: dto.unpublishAt ? new Date(dto.unpublishAt) : null }),
      },
    });
  }

  async deleteSection(productId: string, sectionId: string) {
    await this.requireSection(productId, sectionId);
    await this.prisma.productSection.delete({ where: { id: sectionId } });
  }

  async reorderSections(productId: string, dto: ReorderSectionsDto) {
    await this.requireProduct(productId);
    await this.prisma.$transaction(
      dto.ids.map((id, index) =>
        this.prisma.productSection.update({
          where: { id, productId },
          data: { sortOrder: index },
        }),
      ),
    );
    return { ok: true };
  }

  /**
   * Copy live sections from another product. All-or-nothing; copies land after the target's existing sections in source order.
   * Media references are shared (same Media records), anchors are de-duplicated on the target, and the publish schedule is
   * not carried over — a copy starts as a plain live section.
   */
  async copySections(targetProductId: string, dto: CopySectionsDto) {
    if (dto.fromProductId === targetProductId) throw new BadRequestException("Choose a different product to copy from");
    await this.requireProduct(targetProductId);
    await this.requireProduct(dto.fromProductId);

    const wanted = [...new Set(dto.sectionIds)];
    const sources = await this.prisma.productSection.findMany({
      where: { id: { in: wanted }, productId: dto.fromProductId, draftOf: null },
      orderBy: { sortOrder: "asc" },
    });
    if (sources.length !== wanted.length) throw new NotFoundException("One or more sections were not found on the source product");

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.productSection.findMany({ where: { productId: targetProductId, draftOf: null }, select: { sortOrder: true, anchorSlug: true } });
      const taken = new Set(existing.map((e) => e.anchorSlug).filter((a): a is string => !!a));
      let next = existing.reduce((m, e) => Math.max(m, e.sortOrder), -1) + 1;
      const created = [];
      for (const src of sources) {
        let anchor = src.anchorSlug;
        if (anchor) {
          let candidate = anchor; let n = 2;
          while (taken.has(candidate)) candidate = `${anchor}-${n++}`;
          anchor = candidate;
          taken.add(anchor);
        }
        created.push(await tx.productSection.create({
          data: {
            productId: targetProductId, title: src.title, subtitle: src.subtitle, anchorSlug: anchor, sortOrder: next++,
            isVisible: src.isVisible, visibleOn: toJson(src.visibleOn), bgColor: src.bgColor, layout: src.layout, blocks: toJson(src.blocks),
          },
        }));
      }
      return created;
    });
  }

  /** Save a draft copy (draftOf = original ID), deleting any existing draft for that section. */
  async saveDraft(productId: string, sectionId: string, dto: UpsertSectionDto) {
    await this.requireSection(productId, sectionId);
    const blocks = await this.validateBlocks(dto.blocks ?? []);

    // Delete previous draft if exists
    await this.prisma.productSection.deleteMany({ where: { draftOf: sectionId } });

    return this.prisma.productSection.create({
      data: {
        productId,
        title: dto.title,
        subtitle: dto.subtitle,
        anchorSlug: dto.anchorSlug,
        sortOrder: -1,
        isVisible: dto.isVisible ?? true,
        visibleOn: toJson(dto.visibleOn ?? { mobile: true, tablet: true, desktop: true }),
        bgColor: dto.bgColor,
        layout: dto.layout ?? "full",
        blocks: toJson(blocks),
        draftOf: sectionId,
        publishAt: dto.publishAt ? new Date(dto.publishAt) : null,
        unpublishAt: dto.unpublishAt ? new Date(dto.unpublishAt) : null,
      },
    });
  }

  /** Promote the draft for sectionId: overwrite the live section and delete the draft */
  async publishDraft(productId: string, sectionId: string) {
    const draft = await this.prisma.productSection.findFirst({ where: { draftOf: sectionId, productId } });
    if (!draft) throw new NotFoundException("No draft found for this section");
    const live = await this.requireSection(productId, sectionId);

    return this.prisma.$transaction(async (tx) => {
      await tx.productSection.update({
        where: { id: live.id },
        data: {
          title: draft.title,
          subtitle: draft.subtitle,
          anchorSlug: draft.anchorSlug,
          isVisible: draft.isVisible,
          visibleOn: toJson(draft.visibleOn),
          bgColor: draft.bgColor,
          layout: draft.layout,
          blocks: toJson(draft.blocks),
          publishAt: draft.publishAt,
          unpublishAt: draft.unpublishAt,
        },
      });
      await tx.productSection.delete({ where: { id: draft.id } });
      return tx.productSection.findUniqueOrThrow({ where: { id: live.id } });
    });
  }

  // ─── Templates ─────────────────────────────────────────────────────────────

  async listTemplates() {
    return this.prisma.sectionTemplate.findMany({ orderBy: { usageCount: "desc" } });
  }

  async createTemplate(dto: CreateTemplateDto) {
    const blocks = await this.validateBlocks(dto.blocks);
    return this.prisma.sectionTemplate.create({
      data: { name: dto.name, description: dto.description, blocks: toJson(blocks) },
    });
  }

  async deleteTemplate(id: string) {
    const t = await this.prisma.sectionTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException("Template not found");
    await this.prisma.sectionTemplate.delete({ where: { id } });
  }

  // ─── Preview token ─────────────────────────────────────────────────────────

  /** Returns a short-lived signed token that the storefront can use to show a draft section. */
  generatePreviewToken(sectionId: string): string {
    const secret = process.env["STAFF_PREVIEW_SECRET"] ?? "";
    const ts = Date.now().toString();
    const mac = createHmac("sha256", secret).update(`section-preview:${sectionId}:${ts}`).digest("hex");
    return `${sectionId}:${ts}:${mac}`;
  }

  /** Validate a preview token and return the section (including unreleased drafts). */
  async findByPreviewToken(token: string) {
    const parts = token.split(":");
    if (parts.length !== 3) throw new UnauthorizedException("Invalid preview token");
    const [sectionId, ts, mac] = parts as [string, string, string];
    const secret = process.env["STAFF_PREVIEW_SECRET"] ?? "";
    const age = Date.now() - Number(ts);
    if (!Number.isFinite(age) || age < 0 || age > 10 * 60 * 1000) throw new UnauthorizedException("Preview token expired");
    const expected = createHmac("sha256", secret).update(`section-preview:${sectionId}:${ts}`).digest("hex");
    const valid = mac.length === expected.length && timingSafeEqual(Buffer.from(mac), Buffer.from(expected));
    if (!valid) throw new UnauthorizedException("Invalid preview token");
    const section = await this.prisma.productSection.findUnique({ where: { id: sectionId } });
    if (!section) throw new NotFoundException("Section not found");
    return { ...section, media: await mediaMapForBlocks(this.prisma, section.blocks) };
  }

  // ─── Private helpers ───────────────────────────────────────────────────────

  private async requireProduct(productId: string) {
    const p = await this.prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
    if (!p) throw new NotFoundException("Product not found");
    return p;
  }

  private async requireSection(productId: string, sectionId: string) {
    const s = await this.prisma.productSection.findFirst({ where: { id: sectionId, productId } });
    if (!s) throw new NotFoundException("Section not found");
    return s;
  }

  private async validateBlocks(raw: unknown[]): Promise<unknown> {
    const result = validateBlocksSafe(raw);
    if (!result.success) {
      const issues = (result.error as { issues?: Array<{ path: (string | number)[]; message: string }> }).issues ?? [];
      throw new BadRequestException(`Invalid blocks: ${issues.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ")}`);
    }
    const clean = this.sanitizeBlockHtml(result.data as unknown[]);
    return normalizeBlockMedia(this.prisma, clean);
  }

  /** Attach `media: { [mediaId]: PublicMedia }` to each section so the storefront can render through ResponsiveMedia in one round trip. */
  private async withMedia<T extends { blocks: unknown }>(sections: T[]): Promise<Array<T & { media: Record<string, PublicMedia> }>> {
    const all = new Set<string>();
    for (const s of sections) collectMediaRefs(s.blocks, all);
    const found = await resolveMediaRefs(this.prisma, all);
    return sections.map((s) => {
      const media: Record<string, PublicMedia> = {};
      for (const id of collectMediaRefs(s.blocks)) { const m = found.get(id); if (m) media[id] = toPublicMedia(m); }
      return { ...s, media };
    });
  }

  /** Sanitize HTML content in richText and html blocks at write time. */
  private sanitizeBlockHtml(blocks: unknown[]): unknown[] {
    return blocks.map((block) => {
      const b = block as Record<string, unknown>;
      const type = b["type"] as string;
      const props = b["props"] as Record<string, unknown> | undefined;
      if (!props) return block;
      if (type === "richText" && typeof props["html"] === "string") {
        return { ...b, props: { ...props, html: sanitizeHtml(props["html"]) } };
      }
      if (type === "html" && typeof props["html"] === "string") {
        // Super-admin HTML block: allow more tags but still strip dangerous attrs
        return { ...b, props: { ...props, html: sanitizeHtml(props["html"]) } };
      }
      return block;
    });
  }
}
