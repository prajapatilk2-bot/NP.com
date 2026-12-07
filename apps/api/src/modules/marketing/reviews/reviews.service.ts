import { stripHtml } from "../../../common/security/sanitize.util";
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { OrderStatus, Prisma, PrismaClient, ReviewStatus } from "@nutropact/database";
import { paginated, skipTake } from "../../../common/dto/pagination.dto";
import { TestimonialsService } from "../../testimonials/testimonials.service";
import type { AdminReviewsQueryDto, CreateReviewDto, ReviewListQueryDto } from "../dto/reviews.dto";

const ORDER: Record<string, Prisma.ProductReviewOrderByWithRelationInput[]> = {
  recent: [{ publishedAt: "desc" }, { createdAt: "desc" }],
  helpful: [{ helpfulCount: "desc" }, { createdAt: "desc" }],
  rating_high: [{ rating: "desc" }, { createdAt: "desc" }],
  rating_low: [{ rating: "asc" }, { createdAt: "desc" }],
};
/** Orders that count as a purchase (not cancelled / refunded / still unpaid-pending). */
const PURCHASED: OrderStatus[] = [OrderStatus.CONFIRMED, OrderStatus.PROCESSING, OrderStatus.SHIPPED, OrderStatus.DELIVERED];

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaClient, private readonly testimonials: TestimonialsService) {}

  private async productId(idOrSlug: string): Promise<string> {
    const p = await this.prisma.product.findFirst({ where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] }, select: { id: true } });
    if (!p) throw new NotFoundException("Product not found");
    return p.id;
  }

  async list(idOrSlug: string, q: ReviewListQueryDto) {
    const productId = await this.productId(idOrSlug);
    const where: Prisma.ProductReviewWhereInput = { productId, status: ReviewStatus.APPROVED };
    const [rows, total, groups] = await this.prisma.$transaction([
      this.prisma.productReview.findMany({
        where, ...skipTake(q), orderBy: ORDER[q.sort ?? "recent"],
        select: { id: true, rating: true, title: true, body: true, images: true, isVerified: true, helpfulCount: true, adminReply: true, publishedAt: true, createdAt: true, customer: { select: { firstName: true, lastName: true } } },
      }),
      this.prisma.productReview.count({ where }),
      this.prisma.productReview.groupBy({ by: ["rating"], where, orderBy: { rating: "asc" }, _count: { id: true } }),
    ]);
    const distribution: Record<string, number> = { "5": 0, "4": 0, "3": 0, "2": 0, "1": 0 };
    let sum = 0;
    for (const g of groups) { const n = (g._count as { id: number }).id; distribution[String(g.rating)] = n; sum += g.rating * n; }
    const reviews = rows.map(({ customer, ...r }) => ({
      ...r, reviewerName: customer ? `${customer.firstName} ${(customer.lastName ?? "").charAt(0)}`.trim() + (customer.lastName ? "." : "") : "Customer",
    }));
    return {
      reviews, aggregate: { averageRating: total ? Math.round((sum / total) * 10) / 10 : 0, totalCount: total, distribution },
      page: q.page, limit: q.limit, totalPages: Math.max(1, Math.ceil(total / q.limit)),
    };
  }

  async create(idOrSlug: string, customerId: string, dto: CreateReviewDto) {
    const productId = await this.productId(idOrSlug);
    const existing = await this.prisma.productReview.findFirst({ where: { productId, customerId }, select: { id: true } });
    if (existing) throw new ConflictException("You have already reviewed this product");
    const order = await this.prisma.order.findFirst({
      where: { customerId, status: { in: PURCHASED }, items: { some: { productId } } }, select: { id: true }, orderBy: { createdAt: "desc" },
    });
    try {
      const r = await this.prisma.productReview.create({
        data: { productId, customerId, orderId: order?.id ?? null, isVerified: !!order, rating: dto.rating, title: (dto.title && stripHtml(dto.title)) || null, body: (dto.body && stripHtml(dto.body)) || null, images: dto.images ?? [] },
      });
      return { id: r.id, status: r.status, isVerified: r.isVerified, message: "Thanks! Your review will appear once it has been approved." };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) throw new BadRequestException("Could not save review");
      throw e;
    }
  }

  async helpful(id: string) {
    const r = await this.prisma.productReview.findFirst({ where: { id, status: ReviewStatus.APPROVED }, select: { id: true } });
    if (!r) throw new NotFoundException("Review not found");
    const u = await this.prisma.productReview.update({ where: { id }, data: { helpfulCount: { increment: 1 } }, select: { helpfulCount: true } });
    return { helpfulCount: u.helpfulCount };
  }

  /** Recomputes Product.reviewCount / averageRating from APPROVED reviews. */
  async recalc(productId: string) {
    const a = await this.prisma.productReview.aggregate({ where: { productId, status: ReviewStatus.APPROVED }, _count: { _all: true }, _avg: { rating: true } });
    await this.prisma.product.update({
      where: { id: productId }, data: { reviewCount: a._count._all, averageRating: a._avg.rating == null ? null : Math.round(a._avg.rating * 10) / 10 },
    });
  }

  async adminList(q: AdminReviewsQueryDto) {
    const where: Prisma.ProductReviewWhereInput = {
      ...(q.status ? { status: q.status } : {}), ...(q.productId ? { productId: q.productId } : {}), ...(q.rating ? { rating: q.rating } : {}),
      ...(q.dateFrom || q.dateTo ? { createdAt: { ...(q.dateFrom ? { gte: q.dateFrom } : {}), ...(q.dateTo ? { lte: q.dateTo } : {}) } } : {}),
    };
    const [rows, total, pending] = await this.prisma.$transaction([
      this.prisma.productReview.findMany({
        where, ...skipTake(q), orderBy: { createdAt: "desc" },
        include: { customer: { select: { firstName: true, lastName: true, email: true } }, product: { select: { name: true, slug: true } } },
      }),
      this.prisma.productReview.count({ where }),
      this.prisma.productReview.count({ where: { status: ReviewStatus.PENDING } }),
    ]);
    return { ...paginated(rows, total, q), pendingCount: pending };
  }

  private async moderate(id: string, status: ReviewStatus) {
    const r = await this.prisma.productReview.findUnique({ where: { id }, select: { productId: true, publishedAt: true } });
    if (!r) throw new NotFoundException("Review not found");
    const u = await this.prisma.productReview.update({
      where: { id }, data: { status, ...(status === ReviewStatus.APPROVED ? { publishedAt: new Date() } : {}) },
    });
    await this.recalc(r.productId);
    // 4★+ approved reviews appear on the homepage as testimonials; rejecting hides them again. Never throws.
    if (status === ReviewStatus.APPROVED) await this.testimonials.syncApprovedReview(id);
    else if (status === ReviewStatus.REJECTED) await this.testimonials.unsyncReview(id);
    return u;
  }
  approve(id: string) { return this.moderate(id, ReviewStatus.APPROVED); }
  reject(id: string) { return this.moderate(id, ReviewStatus.REJECTED); }

  async reply(id: string, adminReply: string) {
    const r = await this.prisma.productReview.findUnique({ where: { id }, select: { id: true } });
    if (!r) throw new NotFoundException("Review not found");
    return this.prisma.productReview.update({ where: { id }, data: { adminReply: adminReply.trim() || null } });
  }

  async remove(id: string) {
    const r = await this.prisma.productReview.findUnique({ where: { id }, select: { productId: true } });
    if (!r) throw new NotFoundException("Review not found");
    await this.prisma.productReview.delete({ where: { id } });
    await this.testimonials.unsyncReview(id, true);
    await this.recalc(r.productId);
    return { deleted: true };
  }
}
