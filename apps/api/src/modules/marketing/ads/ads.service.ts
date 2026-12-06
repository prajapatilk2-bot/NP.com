import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient, SleepingAd, SleepingAdStatus } from "@nutropact/database";
import { paginated, skipTake } from "../../../common/dto/pagination.dto";
import type { AdminAdsQueryDto, CreateAdDto, ServingQueryDto, UpdateAdDto } from "../dto/ads.dto";

const MAX_ADS = 5;
export interface ServeCtx { customerId?: string; anonymousId?: string }

/** Fisher–Yates. */
function shuffle<T>(a: T[], rng: () => number): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [r[i], r[j]] = [r[j] as T, r[i] as T]; }
  return r;
}

@Injectable()
export class AdsService {
  private readonly logger = new Logger(AdsService.name);
  constructor(private readonly prisma: PrismaClient) {}

  /** Never throws: any failure yields []. */
  async serve(q: ServingQueryDto, ctx: ServeCtx, rng: () => number = Math.random) {
    try {
      const now = new Date();
      const ads = await this.prisma.sleepingAd.findMany({
        where: {
          status: { in: [SleepingAdStatus.SLEEPING, SleepingAdStatus.ACTIVE] }, placements: { has: q.placement },
          AND: [{ OR: [{ startDate: null }, { startDate: { lte: now } }] }, { OR: [{ endDate: null }, { endDate: { gte: now } }] }],
          ...(q.exclude?.length ? { id: { notIn: q.exclude } } : {}),
        },
      });
      if (!ads.length) return [];
      const needsOrders = ads.some((a) => a.targetNewVisitor || a.targetMinOrders != null);
      const orderCount = ctx.customerId && needsOrders ? await this.prisma.order.count({ where: { customerId: ctx.customerId } }) : 0;
      const needsSeg = ctx.customerId && ads.some((a) => a.targetSegmentIds.length);
      const segs = needsSeg
        ? new Set((await this.prisma.customerSegmentMembership.findMany({ where: { customerId: ctx.customerId, isActive: true }, select: { segmentId: true } })).map((m) => m.segmentId))
        : new Set<string>();
      const eligible = ads.filter((a) => {
        if (a.targetNewVisitor && orderCount > 0) return false;
        if (a.targetMinOrders != null && orderCount < a.targetMinOrders) return false;
        if (a.targetCategoryIds.length && !a.targetCategoryIds.some((c) => q.categoryIds?.includes(c))) return false;
        if (a.targetSegmentIds.length && !a.targetSegmentIds.some((s) => segs.has(s))) return false;
        if (q.placement === "cart" && a.targetCartMin != null && (q.cartValue ?? 0) < a.targetCartMin) return false;
        return true;
      });
      // Shuffle within priority tiers (highest first), then weighted-random pick without replacement inside the tier order.
      const tiers = new Map<number, SleepingAd[]>();
      for (const a of eligible) tiers.set(a.priority, [...(tiers.get(a.priority) ?? []), a]);
      const ordered: SleepingAd[] = [];
      for (const p of [...tiers.keys()].sort((x, y) => y - x)) {
        const pool = shuffle(tiers.get(p) ?? [], rng);
        while (pool.length) {
          const total = pool.reduce((s, a) => s + Math.max(0, a.weight), 0);
          let idx = 0;
          if (total > 0) { let r = rng() * total; idx = pool.findIndex((a) => (r -= Math.max(0, a.weight)) < 0); if (idx < 0) idx = pool.length - 1; }
          ordered.push(...pool.splice(idx, 1));
        }
      }
      return ordered.slice(0, Math.min(q.limit ?? MAX_ADS, MAX_ADS)).map((a) => ({
        id: a.id, adType: a.adType, imageUrl: a.imageUrl, headline: a.headline, subtext: a.subtext, ctaText: a.ctaText, ctaUrl: a.ctaUrl,
        backgroundColor: a.backgroundColor, badgeText: a.badgeText, showAfterSeconds: a.showAfterSeconds, exitIntentOnly: a.exitIntentOnly, maxPerSession: a.maxPerSession,
      }));
    } catch (e) {
      this.logger.warn(`serve failed: ${(e as Error).message}`);
      return [];
    }
  }

  /** Fire-and-forget counter bump. */
  track(kind: "impressions" | "clicks", adId: string): void {
    this.prisma.sleepingAd.updateMany({ where: { id: adId }, data: { [kind]: { increment: 1 } } }).catch((e: Error) => this.logger.warn(`track ${kind}: ${e.message}`));
  }

  async adminList(q: AdminAdsQueryDto) {
    const where: Prisma.SleepingAdWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.adType ? { adType: q.adType } : {}), ...(q.placement ? { placements: { has: q.placement } } : {}) };
    const [rows, total, all] = await this.prisma.$transaction([
      this.prisma.sleepingAd.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" } }),
      this.prisma.sleepingAd.count({ where }),
      this.prisma.sleepingAd.findMany({ select: { status: true, impressions: true, clicks: true } }),
    ]);
    const imp = all.reduce((s, a) => s + a.impressions, 0), clk = all.reduce((s, a) => s + a.clicks, 0);
    const stats = {
      total: all.length, active: all.filter((a) => a.status === "ACTIVE").length, sleeping: all.filter((a) => a.status === "SLEEPING").length,
      impressions: imp, clicks: clk, avgCtr: imp ? Math.round((clk / imp) * 10000) / 100 : 0,
    };
    return { ...paginated(rows, total, q), stats };
  }

  async get(id: string) {
    const a = await this.prisma.sleepingAd.findUnique({ where: { id } });
    if (!a) throw new NotFoundException("Ad not found");
    return a;
  }

  create(dto: CreateAdDto) {
    return this.prisma.sleepingAd.create({ data: { ...dto, name: dto.name.trim(), placements: dto.placements ?? [], targetCategoryIds: dto.targetCategoryIds ?? [], targetSegmentIds: dto.targetSegmentIds ?? [] } });
  }
  async update(id: string, dto: UpdateAdDto) { await this.get(id); return this.prisma.sleepingAd.update({ where: { id }, data: dto }); }
  async setStatus(id: string, status: SleepingAdStatus) { await this.get(id); return this.prisma.sleepingAd.update({ where: { id }, data: { status } }); }
  async remove(id: string) { await this.get(id); await this.prisma.sleepingAd.delete({ where: { id } }); return { deleted: true }; }
  async stats(id: string) {
    const a = await this.get(id);
    return { impressions: a.impressions, clicks: a.clicks, ctr: a.impressions ? Math.round((a.clicks / a.impressions) * 10000) / 100 : 0 };
  }
}
