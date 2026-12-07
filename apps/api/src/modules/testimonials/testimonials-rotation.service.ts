import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaClient, Testimonial, TestimonialStatus } from "@nutropact/database";
import type { Redis } from "ioredis";
import { SECURITY_REDIS } from "../../common/security/redis.provider";

export const HOMEPAGE_CACHE_KEY = "testimonials:homepage";
export const SUMMARY_CACHE_KEY = "testimonials:summary";
const DAY_MS = 24 * 60 * 60 * 1000;
const SIX_HOURS = 6 * 60 * 60 * 1000;

export interface RotationSettings { days: number; minRating: number; maxCount: number }

/** Homepage rotation engine: features 4★+ testimonials for N days, then lets newer ones take their place. */
@Injectable()
export class TestimonialsRotationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Testimonials");
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly prisma: PrismaClient, @Inject(SECURITY_REDIS) private readonly redis: Redis) {}

  // Same pattern as the recommendations engine: startup delay + setInterval, unref'd so it never holds the process open.
  onModuleInit() {
    const first = setTimeout(() => void this.expireOldFeatured(), 30_000);
    const every = setInterval(() => void this.expireOldFeatured(), SIX_HOURS);
    first.unref(); every.unref();
    this.timers.push(first, every);
  }
  onModuleDestroy() { this.timers.forEach((t) => clearTimeout(t)); }

  private async num(key: string, fallback: number, min: number, max: number): Promise<number> {
    try {
      const row = await this.prisma.settings.findUnique({ where: { key } });
      const n = parseInt(row?.value ?? "", 10);
      return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
    } catch { return fallback; }
  }
  async settings(): Promise<RotationSettings> {
    const [days, minRating, maxCount] = await Promise.all([
      this.num("testimonial.homepage_days", 7, 1, 365),
      this.num("testimonial.min_rating_to_feature", 4, 1, 5),
      this.num("testimonial.max_homepage_count", 20, 1, 100),
    ]);
    return { days, minRating, maxCount };
  }

  async invalidateCache(): Promise<void> {
    try { await this.redis.del(HOMEPAGE_CACHE_KEY, SUMMARY_CACHE_KEY); } catch { /* cache is best-effort; TTL is 5 min */ }
  }

  /** Features a testimonial for N days. A permanent pin (featured + no expiry) is left untouched. */
  async featureOnHomepage(t: Pick<Testimonial, "id" | "featuredOnHomepage" | "homepageExpiresAt">): Promise<Testimonial | null> {
    if (t.featuredOnHomepage && t.homepageExpiresAt === null) return null;
    const { days } = await this.settings();
    const now = new Date();
    const u = await this.prisma.testimonial.update({
      where: { id: t.id }, data: { featuredOnHomepage: true, homepageExpiresAt: new Date(now.getTime() + days * DAY_MS), approvedAt: now },
    });
    await this.invalidateCache();
    return u;
  }

  /** Un-features every testimonial whose window has passed. Never throws (runs on a timer). */
  async expireOldFeatured(): Promise<{ expiredCount: number }> {
    try {
      const r = await this.prisma.testimonial.updateMany({
        where: { featuredOnHomepage: true, homepageExpiresAt: { lt: new Date() } }, data: { featuredOnHomepage: false },
      });
      if (r.count > 0) await this.invalidateCache();
      this.logger.log(JSON.stringify({ event: "TESTIMONIALS_ROTATED", expiredCount: r.count }));
      return { expiredCount: r.count };
    } catch (e) {
      this.logger.warn(`rotation failed: ${(e as Error).message}`);
      return { expiredCount: 0 };
    }
  }

  isApproved(s: TestimonialStatus) { return s === TestimonialStatus.APPROVED; }
}
