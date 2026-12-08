import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { AdPlatform, MarketingMetricSnapshot, Prisma, PrismaClient } from "@nutropact/database";
import { paginated } from "../../common/dto/pagination.dto";
import { AD_PLATFORMS } from "./metrics-compute.service";
import { aggregate, type Aggregate } from "./metrics-aggregate";
import type { RoasCampaignsQueryDto, RoasQueryDto } from "./dto/roas.dto";

const DAY = 86_400_000;
const MAX_RANGE_DAYS = 366;
const key = (d: Date) => d.toISOString().slice(0, 10);

/** Parses and validates YYYY-MM-DD (UTC). */
export function parseDay(s: string, field = "date"): Date {
  const d = new Date(`${s}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || key(d) !== s) throw new BadRequestException(`${field} is not a valid date`);
  return d;
}
export function parseRange(from: string, to: string) {
  const f = parseDay(from, "from"), t = parseDay(to, "to");
  if (f > t) throw new BadRequestException("from must not be after to");
  if ((t.getTime() - f.getTime()) / DAY + 1 > MAX_RANGE_DAYS) throw new BadRequestException(`range must be at most ${MAX_RANGE_DAYS} days`);
  return { from: f, to: t };
}
const startOfWeek = (d: Date) => new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY);
const startOfMonth = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const bucketOf = (g: "day" | "week" | "month") => (g === "month" ? startOfMonth : g === "week" ? startOfWeek : (d: Date) => d);

type Snap = Pick<MarketingMetricSnapshot, "date" | "spend" | "revenue" | "grossProfit" | "orders" | "newCustomers" | "iroas">;
const num = (d: Prisma.Decimal.Value | null | undefined) => Number(d ?? 0);

@Injectable()
export class RoasReportsService {
  constructor(private readonly prisma: PrismaClient) {}

  /** Platform rows for `platform` (or all four platforms combined) + the all-platform rows (for MER), grouped by day. */
  private async load(from: Date, to: Date, platform?: AdPlatform, campaignId?: string) {
    const where: Prisma.MarketingMetricSnapshotWhereInput = campaignId
      ? { date: { gte: from, lte: to }, campaignId, ...(platform ? { platform } : { platform: { not: null } }) }
      : { date: { gte: from, lte: to }, campaignId: null, platform: platform ?? { in: [...AD_PLATFORMS] } };
    const [ads, all] = await Promise.all([
      this.prisma.marketingMetricSnapshot.findMany({ where, orderBy: { date: "asc" } }),
      this.prisma.marketingMetricSnapshot.findMany({ where: { date: { gte: from, lte: to }, platform: null, campaignId: null } }),
    ]);
    return { ads, all };
  }

  private combine(ads: Snap[], all: Snap[]): Aggregate { return { ...aggregate(ads), mer: aggregate(all).mer }; }

  private series(from: Date, to: Date, g: "day" | "week" | "month", ads: Snap[], all: Snap[]) {
    const b = bucketOf(g), buckets = new Map<string, { ads: Snap[]; all: Snap[] }>();
    // Pre-fill so charts show zero days instead of gaps.
    for (let t = b(from); t <= to; t = g === "month" ? new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1)) : new Date(t.getTime() + (g === "week" ? 7 : 1) * DAY)) buckets.set(key(t), { ads: [], all: [] });
    for (const r of ads) buckets.get(key(b(r.date)))?.ads.push(r);
    for (const r of all) buckets.get(key(b(r.date)))?.all.push(r);
    return [...buckets.entries()].map(([date, v]) => ({ date, ...this.combine(v.ads, v.all) }));
  }

  async roas(q: RoasQueryDto) {
    const { from, to } = parseRange(q.from, q.to);
    const days = Math.round((to.getTime() - from.getTime()) / DAY) + 1;
    const prevTo = new Date(from.getTime() - DAY), prevFrom = new Date(prevTo.getTime() - (days - 1) * DAY);
    const [cur, prev, last] = await Promise.all([
      this.load(from, to, q.platform, q.campaignId), this.load(prevFrom, prevTo, q.platform, q.campaignId),
      this.prisma.dailyAdSpend.aggregate({ _max: { syncedAt: true } }),
    ]);
    const sparkFrom = new Date(Math.max(from.getTime(), to.getTime() - 6 * DAY));
    return {
      from: q.from, to: q.to, groupBy: q.groupBy, platform: q.platform ?? null,
      rows: this.series(from, to, q.groupBy, cur.ads, cur.all),
      summary: this.combine(cur.ads, cur.all),
      previous: this.combine(prev.ads, prev.all),
      sparklines: this.series(sparkFrom, to, "day", cur.ads, cur.all),
      lastSyncedAt: last._max.syncedAt,
    };
  }

  async spendBreakdown(q: { from: string; to: string }) {
    const { from, to } = parseRange(q.from, q.to);
    const rows = await this.prisma.dailyAdSpend.findMany({ where: { date: { gte: from, lte: to } }, select: { date: true, platform: true, spend: true } });
    const byDay = new Map<string, Record<string, number>>();
    for (let t = from; t <= to; t = new Date(t.getTime() + DAY)) byDay.set(key(t), Object.fromEntries(AD_PLATFORMS.map((p) => [p, 0])));
    for (const r of rows) { const d = byDay.get(key(r.date)); if (d) d[r.platform] = (d[r.platform] ?? 0) + num(r.spend); }
    return [...byDay.entries()].map(([date, v]) => ({ date, ...v, total: Object.values(v).reduce((a, b) => a + b, 0) }));
  }

  async campaigns(q: RoasCampaignsQueryDto) {
    const { from, to } = parseRange(q.from, q.to);
    const platform = q.platform ? { platform: q.platform } : {};
    const [spend, snaps, ours] = await Promise.all([
      this.prisma.dailyAdSpend.findMany({ where: { date: { gte: from, lte: to }, campaignId: { not: null }, ...platform }, select: { platform: true, campaignId: true, spend: true, impressions: true, clicks: true, platformRaw: true, date: true } }),
      this.prisma.marketingMetricSnapshot.findMany({ where: { date: { gte: from, lte: to }, campaignId: { not: null }, platform: q.platform ?? { not: null } } }),
      this.prisma.adCampaign.findMany({ select: { name: true, externalIds: true, metaCampaignId: true, googleCampaignId: true, tiktokCampaignId: true } }),
    ]);
    // Our own campaign names win over the platform's (matched through AdCampaign.externalIds / legacy id columns).
    const ourName = new Map<string, string>();
    for (const c of ours) {
      for (const [p, id] of Object.entries((c.externalIds ?? {}) as Record<string, unknown>)) if (typeof id === "string" && id) ourName.set(`${p.toUpperCase()}|${id}`, c.name);
      if (c.metaCampaignId) ourName.set(`META|${c.metaCampaignId}`, c.name);
      if (c.googleCampaignId) ourName.set(`GOOGLE|${c.googleCampaignId}`, c.name);
      if (c.tiktokCampaignId) ourName.set(`TIKTOK|${c.tiktokCampaignId}`, c.name);
    }
    const groups = new Map<string, { platform: AdPlatform; campaignId: string; name: string | null; spend: number; impressions: number; clicks: number; snaps: MarketingMetricSnapshot[] }>();
    for (const r of spend) {
      const k = `${r.platform}|${r.campaignId}`;
      const g = groups.get(k) ?? { platform: r.platform, campaignId: r.campaignId as string, name: null, spend: 0, impressions: 0, clicks: 0, snaps: [] };
      g.spend += num(r.spend); g.impressions += r.impressions; g.clicks += r.clicks;
      g.name = ((r.platformRaw ?? {}) as { campaign_name?: string | null }).campaign_name ?? g.name;
      groups.set(k, g);
    }
    for (const s of snaps) groups.get(`${s.platform}|${s.campaignId}`)?.snaps.push(s);
    const all = [...groups.values()].map((g) => {
      const a = aggregate(g.snaps.length ? g.snaps : []);
      // Spend comes from the platform rows (authoritative); revenue/orders from snapshots; ratios are recomputed from those.
      const spendN = g.spend, rev = a.revenue, gp = a.grossProfit;
      return { platform: g.platform, campaignId: g.campaignId, name: ourName.get(`${g.platform}|${g.campaignId}`) ?? g.name ?? g.campaignId, spend: spendN, impressions: g.impressions, clicks: g.clicks, revenue: rev, orders: a.orders,
        roas: spendN ? rev / spendN : 0, poas: spendN ? gp / spendN : 0, cpa: a.orders ? spendN / a.orders : 0 };
    });
    const dir = q.dir === "asc" ? 1 : -1;
    all.sort((x, y) => (q.sortBy === "name" ? x.name.localeCompare(y.name) : (x[q.sortBy] as number) - (y[q.sortBy] as number)) * dir || y.spend - x.spend);
    const page = all.slice((q.page - 1) * q.limit, q.page * q.limit);
    return paginated(page, all.length, q);
  }

  async listAlerts() { return this.prisma.metricsAlertRule.findMany({ orderBy: { createdAt: "desc" } }); }
  async getAlert(id: string) {
    const r = await this.prisma.metricsAlertRule.findUnique({ where: { id } });
    if (!r) throw new NotFoundException("Alert rule not found");
    return r;
  }
}
