import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient, Testimonial, TestimonialSource, TestimonialStatus, TestimonialType } from "@nutropact/database";
import type { Redis } from "ioredis";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { SECURITY_REDIS } from "../../common/security/redis.provider";
import type { AdminTestimonialsQueryDto, BulkApproveDto, CreateTestimonialDto, PublicTestimonialsQueryDto, UpdateTestimonialDto } from "./dto/testimonials.dto";
import { assertTypeContent, clean, safeUrl, safeUrls } from "./testimonial-input";
import { HOMEPAGE_CACHE_KEY, SUMMARY_CACHE_KEY, TestimonialsRotationService } from "./testimonials-rotation.service";
import { deriveVideoThumbnail } from "./video.util";

const CACHE_TTL_S = 300;
const PUBLIC_SELECT = {
  id: true, type: true, source: true, customerName: true, customerHandle: true, customerLocation: true, customerAvatarUrl: true,
  rating: true, title: true, body: true, imageUrls: true, videoUrl: true, videoThumbnailUrl: true, approvedAt: true, createdAt: true,
  product: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.TestimonialSelect;

type Ctx = { actor?: string; ip?: string };

@Injectable()
export class TestimonialsService {
  private readonly logger = new Logger("Testimonials");
  constructor(private readonly prisma: PrismaClient, private readonly rotation: TestimonialsRotationService, @Inject(SECURITY_REDIS) private readonly redis: Redis) {}

  /* ───────────── public ───────────── */

  async homepage() {
    try {
      const hit = await this.redis.get(HOMEPAGE_CACHE_KEY);
      if (hit) return JSON.parse(hit);
    } catch { /* cache miss / redis down → query */ }
    const { maxCount } = await this.rotation.settings();
    const now = new Date();
    const rows = await this.prisma.testimonial.findMany({
      where: { featuredOnHomepage: true, status: TestimonialStatus.APPROVED, OR: [{ homepageExpiresAt: null }, { homepageExpiresAt: { gt: now } }] },
      orderBy: [{ homepagePriority: "desc" }, { approvedAt: "desc" }, { createdAt: "desc" }], take: maxCount, select: PUBLIC_SELECT,
    });
    try { await this.redis.set(HOMEPAGE_CACHE_KEY, JSON.stringify(rows), "EX", CACHE_TTL_S); } catch { /* best effort */ }
    return rows;
  }

  /** Average + count over every APPROVED testimonial (header of the homepage section). */
  async summary() {
    try {
      const hit = await this.redis.get(SUMMARY_CACHE_KEY);
      if (hit) return JSON.parse(hit);
    } catch { /* fall through */ }
    const a = await this.prisma.testimonial.aggregate({ where: { status: TestimonialStatus.APPROVED }, _avg: { rating: true }, _count: { _all: true } });
    const out = { average: a._avg.rating == null ? 0 : Math.round(a._avg.rating * 10) / 10, total: a._count._all };
    try { await this.redis.set(SUMMARY_CACHE_KEY, JSON.stringify(out), "EX", CACHE_TTL_S); } catch { /* best effort */ }
    return out;
  }

  async publicList(q: PublicTestimonialsQueryDto) {
    const where: Prisma.TestimonialWhereInput = { status: TestimonialStatus.APPROVED, ...(q.type ? { type: q.type } : {}), ...(q.productId ? { productId: q.productId } : {}) };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.testimonial.findMany({ where, ...skipTake(q), orderBy: [{ approvedAt: "desc" }, { createdAt: "desc" }], select: PUBLIC_SELECT }),
      this.prisma.testimonial.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  /* ───────────── admin read ───────────── */

  async adminList(q: AdminTestimonialsQueryDto) {
    const where: Prisma.TestimonialWhereInput = {
      ...(q.status ? { status: q.status } : {}), ...(q.type ? { type: q.type } : {}), ...(q.source ? { source: q.source } : {}),
      ...(q.rating ? { rating: q.rating } : {}), ...(q.productId ? { productId: q.productId } : {}),
      ...(q.q ? { OR: [{ customerName: { contains: q.q, mode: "insensitive" } }, { body: { contains: q.q, mode: "insensitive" } }, { title: { contains: q.q, mode: "insensitive" } }] } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.testimonial.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" }, include: { product: { select: { id: true, name: true, slug: true } } } }),
      this.prisma.testimonial.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  async stats() {
    const now = new Date();
    const [total, pending, featured, expiring, google] = await this.prisma.$transaction([
      this.prisma.testimonial.count(),
      this.prisma.testimonial.count({ where: { status: TestimonialStatus.PENDING } }),
      this.prisma.testimonial.count({ where: { featuredOnHomepage: true, status: TestimonialStatus.APPROVED, OR: [{ homepageExpiresAt: null }, { homepageExpiresAt: { gt: now } }] } }),
      this.prisma.testimonial.count({ where: { featuredOnHomepage: true, homepageExpiresAt: { gt: now, lte: new Date(now.getTime() + 24 * 3600_000) } } }),
      this.prisma.testimonial.count({ where: { source: TestimonialSource.GOOGLE } }),
    ]);
    return { total, pending, featured, expiringIn24h: expiring, google };
  }

  async get(id: string) {
    const t = await this.prisma.testimonial.findUnique({ where: { id }, include: { product: { select: { id: true, name: true, slug: true } } } });
    if (!t) throw new NotFoundException("Testimonial not found");
    return t;
  }

  /* ───────────── admin write ───────────── */

  private async checkProduct(productId: string | null) {
    if (!productId) return;
    const p = await this.prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
    if (!p) throw new BadRequestException("Product not found");
  }

  async create(dto: CreateTestimonialDto, ctx: Ctx = {}) {
    const videoUrl = safeUrl(dto.videoUrl, ctx);
    const imageUrls = safeUrls(dto.imageUrls, ctx);
    const body = clean(dto.body, 5000);
    const type = dto.type ?? (videoUrl ? TestimonialType.VIDEO : imageUrls.length ? (body ? TestimonialType.MIXED : TestimonialType.IMAGE) : TestimonialType.WRITTEN);
    assertTypeContent(type, { body, imageUrls, videoUrl });
    const name = clean(dto.customerName, 120);
    if (!name) throw new BadRequestException("customerName is required");
    const productId = dto.productId || null;
    await this.checkProduct(productId);
    const thumb = safeUrl(dto.videoThumbnailUrl, ctx) ?? (videoUrl ? await deriveVideoThumbnail(videoUrl) : null);
    const status = dto.status ?? TestimonialStatus.PENDING;
    const t = await this.prisma.testimonial.create({
      data: {
        type, source: TestimonialSource.MANUAL, status: TestimonialStatus.PENDING,
        customerName: name, customerHandle: clean(dto.customerHandle, 120), customerLocation: clean(dto.customerLocation, 120), customerAvatarUrl: safeUrl(dto.customerAvatarUrl, ctx),
        rating: dto.rating, title: clean(dto.title, 255), body, imageUrls, videoUrl, videoThumbnailUrl: thumb, productId, adminNote: clean(dto.adminNote, 1000),
      },
    });
    await this.rotation.invalidateCache();
    return status === TestimonialStatus.APPROVED ? this.approve(t.id) : status === TestimonialStatus.REJECTED ? this.reject(t.id) : t;
  }

  async update(id: string, dto: UpdateTestimonialDto, ctx: Ctx = {}) {
    const cur = await this.get(id);
    const data: Prisma.TestimonialUncheckedUpdateInput = {};
    if (dto.customerName !== undefined) { const n = clean(dto.customerName, 120); if (!n) throw new BadRequestException("customerName cannot be empty"); data.customerName = n; }
    if (dto.customerHandle !== undefined) data.customerHandle = clean(dto.customerHandle, 120);
    if (dto.customerLocation !== undefined) data.customerLocation = clean(dto.customerLocation, 120);
    if (dto.customerAvatarUrl !== undefined) data.customerAvatarUrl = safeUrl(dto.customerAvatarUrl, ctx);
    if (dto.rating !== undefined) data.rating = dto.rating;
    if (dto.title !== undefined) data.title = clean(dto.title, 255);
    if (dto.body !== undefined) data.body = clean(dto.body, 5000);
    if (dto.imageUrls !== undefined) data.imageUrls = safeUrls(dto.imageUrls, ctx);
    if (dto.videoUrl !== undefined) {
      const v = safeUrl(dto.videoUrl, ctx);
      data.videoUrl = v;
      if (dto.videoThumbnailUrl === undefined) data.videoThumbnailUrl = v ? await deriveVideoThumbnail(v) : null;
    }
    if (dto.videoThumbnailUrl !== undefined) data.videoThumbnailUrl = safeUrl(dto.videoThumbnailUrl, ctx);
    if (dto.productId !== undefined) { const p = dto.productId || null; await this.checkProduct(p); data.productId = p; }
    if (dto.adminNote !== undefined) data.adminNote = clean(dto.adminNote, 1000);
    if (dto.homepagePriority !== undefined) data.homepagePriority = dto.homepagePriority;
    if (dto.type !== undefined) data.type = dto.type;
    const type = (data.type as TestimonialType | undefined) ?? cur.type;
    assertTypeContent(type, {
      body: (data.body !== undefined ? (data.body as string | null) : cur.body),
      imageUrls: (data.imageUrls !== undefined ? (data.imageUrls as string[]) : cur.imageUrls),
      videoUrl: (data.videoUrl !== undefined ? (data.videoUrl as string | null) : cur.videoUrl),
    });
    let updated = await this.prisma.testimonial.update({ where: { id }, data });
    if (dto.status && dto.status !== cur.status) {
      updated = dto.status === TestimonialStatus.APPROVED ? await this.approve(id) : dto.status === TestimonialStatus.REJECTED ? await this.reject(id)
        : await this.prisma.testimonial.update({ where: { id }, data: { status: TestimonialStatus.PENDING, featuredOnHomepage: false } });
    }
    await this.rotation.invalidateCache();
    return updated;
  }

  async remove(id: string) {
    await this.get(id);
    await this.prisma.testimonial.delete({ where: { id } });
    await this.rotation.invalidateCache();
    return { deleted: true };
  }

  /* ───────────── moderation ───────────── */

  async approve(id: string): Promise<Testimonial> {
    const t = await this.get(id);
    const { minRating } = await this.rotation.settings();
    let u = await this.prisma.testimonial.update({ where: { id }, data: { status: TestimonialStatus.APPROVED, approvedAt: new Date() } });
    if (t.rating >= minRating) u = (await this.rotation.featureOnHomepage(u)) ?? u;
    await this.rotation.invalidateCache();
    return u;
  }

  async reject(id: string): Promise<Testimonial> {
    await this.get(id);
    const u = await this.prisma.testimonial.update({ where: { id }, data: { status: TestimonialStatus.REJECTED, featuredOnHomepage: false } });
    await this.rotation.invalidateCache();
    return u;
  }

  async pin(id: string): Promise<Testimonial> {
    await this.get(id);
    const u = await this.prisma.testimonial.update({ where: { id }, data: { featuredOnHomepage: true, homepageExpiresAt: null } });
    await this.rotation.invalidateCache();
    return u;
  }

  async unpin(id: string): Promise<Testimonial> {
    await this.get(id);
    const u = await this.prisma.testimonial.update({ where: { id }, data: { featuredOnHomepage: false, homepageExpiresAt: null } });
    await this.rotation.invalidateCache();
    return u;
  }

  async bulkApprove(dto: BulkApproveDto) {
    if (!dto.ids?.length && dto.minRating == null) throw new BadRequestException("Provide ids and/or minRating");
    const or: Prisma.TestimonialWhereInput[] = [];
    if (dto.ids?.length) or.push({ id: { in: dto.ids } });
    if (dto.minRating != null) or.push({ status: TestimonialStatus.PENDING, rating: { gte: dto.minRating } });
    const rows = await this.prisma.testimonial.findMany({ where: { status: { not: TestimonialStatus.APPROVED }, OR: or }, select: { id: true } });
    let approved = 0;
    for (const r of rows) { await this.approve(r.id); approved++; }
    return { approved };
  }

  async bulkReject(ids: string[]) {
    const r = await this.prisma.testimonial.updateMany({ where: { id: { in: ids } }, data: { status: TestimonialStatus.REJECTED, featuredOnHomepage: false } });
    await this.rotation.invalidateCache();
    return { rejected: r.count };
  }

  async bulkDelete(ids: string[]) {
    const r = await this.prisma.testimonial.deleteMany({ where: { id: { in: ids } } });
    await this.rotation.invalidateCache();
    return { deleted: r.count };
  }

  /* ───────────── ProductReview sync ───────────── */

  /** Called after a ProductReview is APPROVED. Never throws — review moderation must not fail because of this. */
  async syncApprovedReview(reviewId: string): Promise<void> {
    try {
      const r = await this.prisma.productReview.findUnique({ where: { id: reviewId }, include: { customer: { select: { firstName: true, lastName: true } } } });
      if (!r) return;
      const { minRating } = await this.rotation.settings();
      if (r.rating < minRating) return;
      const existing = await this.prisma.testimonial.findUnique({ where: { productReviewId: r.id } });
      if (existing) {
        if (existing.status !== TestimonialStatus.APPROVED) {
          const u = await this.prisma.testimonial.update({ where: { id: existing.id }, data: { status: TestimonialStatus.APPROVED, approvedAt: new Date() } });
          await this.rotation.featureOnHomepage(u);
        }
        await this.rotation.invalidateCache();
        return;
      }
      const last = r.customer?.lastName?.trim();
      const name = r.customer ? `${r.customer.firstName}${last ? ` ${last.charAt(0).toUpperCase()}.` : ""}`.trim() : "Customer";
      const t = await this.prisma.testimonial.create({
        data: {
          type: TestimonialType.WRITTEN, source: TestimonialSource.PRODUCT_REVIEW, status: TestimonialStatus.APPROVED,
          customerName: name || "Customer", customerHandle: "Verified Purchase", rating: r.rating, title: r.title, body: r.body,
          productId: r.productId, productReviewId: r.id, approvedAt: new Date(),
        },
      });
      await this.rotation.featureOnHomepage(t);
      await this.rotation.invalidateCache();
    } catch (e) { this.logger.warn(`review→testimonial sync failed: ${(e as Error).message}`); }
  }

  /** Review rejected (or deleted): hide the synced testimonial. */
  async unsyncReview(reviewId: string, remove = false): Promise<void> {
    try {
      const t = await this.prisma.testimonial.findUnique({ where: { productReviewId: reviewId }, select: { id: true } });
      if (!t) return;
      if (remove) await this.prisma.testimonial.delete({ where: { id: t.id } });
      else await this.prisma.testimonial.update({ where: { id: t.id }, data: { status: TestimonialStatus.REJECTED, featuredOnHomepage: false } });
      await this.rotation.invalidateCache();
    } catch (e) { this.logger.warn(`review→testimonial unsync failed: ${(e as Error).message}`); }
  }
}
