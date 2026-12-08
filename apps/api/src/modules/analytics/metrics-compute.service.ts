import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform, OrderStatus, PaymentStatus, Prisma, PrismaClient, RefundStatus } from "@nutropact/database";
import { utcDay } from "./spend-sync/spend-sync.util";

const DAY = 86_400_000;
const D = (v: Prisma.Decimal.Value = 0) => new Prisma.Decimal(v);
const ZERO = D(0);
const CAP = D("999999.9999"); // Decimal(10,4)
const MIN_ORGANIC_SESSIONS = 50; // below this the organic conversion rate is too noisy to base an incremental estimate on
export const AD_PLATFORMS = [AdPlatform.META, AdPlatform.GOOGLE, AdPlatform.TIKTOK, AdPlatform.PINTEREST] as const;

/** Heuristic for orders / sessions that carry only a utm_source. Anything else is organic or unattributed (null). */
export function platformOfSource(utmSource?: string | null): AdPlatform | null {
  const s = utmSource?.trim().toLowerCase();
  if (!s) return null;
  if (["facebook", "fb", "instagram", "ig", "meta"].includes(s)) return AdPlatform.META;
  if (["google", "cpc", "adwords"].includes(s)) return AdPlatform.GOOGLE;
  if (s === "tiktok") return AdPlatform.TIKTOK;
  if (s === "pinterest") return AdPlatform.PINTEREST;
  return null;
}

export interface Inputs { spend: Prisma.Decimal; revenue: Prisma.Decimal; grossProfit: Prisma.Decimal; orders: number }
const clamp = (d: Prisma.Decimal) => (d.gt(CAP) ? CAP : d.lt(CAP.neg()) ? CAP.neg() : d);
const ratio = (a: Prisma.Decimal, b: Prisma.Decimal) => (b.isZero() ? ZERO : clamp(a.div(b)));

/** The metric formulas. Zero denominators give 0 (iROAS is handled separately: null when it cannot be computed). */
export function metricsOf(i: Inputs) {
  return {
    roas: ratio(i.revenue, i.spend),
    roi: ratio(i.grossProfit.sub(i.spend), i.spend),
    cpa: i.orders === 0 ? ZERO : clamp(i.spend.div(i.orders)),
    acos: ratio(i.spend, i.revenue).mul(100),
    poas: ratio(i.grossProfit, i.spend),
  };
}

type Acc = Inputs & { newCustomers: number };
const blank = (): Acc => ({ spend: D(0), revenue: D(0), grossProfit: D(0), orders: 0, newCustomers: 0 });

const orderSelect = {
  id: true, customerId: true, totalAmount: true, shippingAmount: true, utmSource: true, utmCampaign: true,
  attribution: { select: { platform: true, campaign: { select: { externalIds: true, metaCampaignId: true, googleCampaignId: true, tiktokCampaignId: true } } } },
  items: { select: { quantity: true, variant: { select: { sku: true, costPrice: true } } } },
  refunds: { select: { amount: true, status: true } },
} satisfies Prisma.OrderSelect;
type OrderRow = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

@Injectable()
export class MetricsComputeService {
  private readonly logger = new Logger(MetricsComputeService.name);
  constructor(private readonly prisma: PrismaClient) {}

  private platformOf(o: Pick<OrderRow, "attribution" | "utmSource">): AdPlatform | null {
    const a = o.attribution?.platform;
    if (a) return (AD_PLATFORMS as readonly AdPlatform[]).includes(a) ? a : null; // WhatsApp / email / SMS / internal conversions have no ad spend
    return platformOfSource(o.utmSource);
  }

  /** Platform campaign id for the order: the attributed campaign's externalIds / legacy id, else utm_campaign matching a synced campaign's id or name. */
  private campaignOf(o: OrderRow, platform: AdPlatform, known: Map<string, string | null>): string | null {
    const c = o.attribution?.campaign;
    if (c) {
      const ext = (c.externalIds ?? {}) as Record<string, unknown>;
      const key = platform.toLowerCase();
      const legacy = platform === AdPlatform.META ? c.metaCampaignId : platform === AdPlatform.GOOGLE ? c.googleCampaignId : platform === AdPlatform.TIKTOK ? c.tiktokCampaignId : null;
      const id = typeof ext[key] === "string" && ext[key] ? (ext[key] as string) : legacy;
      if (id && known.has(id)) return id;
    }
    const utm = o.utmCampaign?.trim().toLowerCase();
    if (utm) for (const [id, name] of known) if (id.toLowerCase() === utm || name?.toLowerCase() === utm) return id;
    return null;
  }

  async computeDate(date: Date): Promise<void> {
    const day = utcDay(date), next = new Date(day.getTime() + DAY);
    const [spendRows, orders] = await Promise.all([
      this.prisma.dailyAdSpend.findMany({ where: { date: day } }),
      this.prisma.order.findMany({ where: { paymentStatus: PaymentStatus.PAID, status: { not: OrderStatus.CANCELLED }, createdAt: { gte: day, lt: next } }, select: orderSelect }),
    ]);

    // "New customer" = no earlier paid, non-cancelled order. Guest orders (no customer record) count as new.
    const ids = [...new Set(orders.flatMap((o) => (o.customerId ? [o.customerId] : [])))];
    const returning = new Set(ids.length ? (await this.prisma.order.findMany({ where: { customerId: { in: ids }, paymentStatus: PaymentStatus.PAID, status: { not: OrderStatus.CANCELLED }, createdAt: { lt: day } }, select: { customerId: true }, distinct: ["customerId"] })).map((r) => r.customerId as string) : []);
    const firstOrderSeen = new Set<string>();

    const known = new Map<AdPlatform, Map<string, string | null>>(AD_PLATFORMS.map((p) => [p, new Map()]));
    const acc = new Map<string, Acc>(); // `${platform}|${campaignId}` ("" = platform rollup, "ALL|" = all-platform)
    const get = (k: string) => acc.get(k) ?? acc.set(k, blank()).get(k) as Acc;
    for (const r of spendRows) {
      const name = ((r.platformRaw ?? {}) as { campaign_name?: string | null }).campaign_name ?? null;
      if (r.campaignId) { known.get(r.platform)?.set(r.campaignId, name); get(`${r.platform}|${r.campaignId}`).spend = get(`${r.platform}|${r.campaignId}`).spend.add(r.spend); }
      get(`${r.platform}|`).spend = get(`${r.platform}|`).spend.add(r.spend);
      get("ALL|").spend = get("ALL|").spend.add(r.spend);
    }

    let missingCost = 0;
    for (const o of orders) {
      let cogs = D(0);
      for (const it of o.items) {
        if (it.variant.costPrice === null) { missingCost += 1; continue; } // no cost price → treated as 0 (profit is then overstated)
        cogs = cogs.add(D(it.variant.costPrice).mul(it.quantity));
      }
      const refunded = o.refunds.filter((r) => r.status === RefundStatus.PROCESSED).reduce((s, r) => s.add(r.amount), D(0));
      const revenue = D(o.totalAmount), profit = revenue.sub(cogs).sub(o.shippingAmount).sub(refunded);
      const isNew = o.customerId ? !returning.has(o.customerId) && !firstOrderSeen.has(o.customerId) : true;
      if (o.customerId) firstOrderSeen.add(o.customerId);

      const targets = ["ALL|"];
      const p = this.platformOf(o);
      if (p) {
        targets.push(`${p}|`);
        const c = this.campaignOf(o, p, known.get(p) as Map<string, string | null>);
        if (c) targets.push(`${p}|${c}`);
      }
      for (const k of targets) { const a = get(k); a.revenue = a.revenue.add(revenue); a.grossProfit = a.grossProfit.add(profit); a.orders += 1; if (isNew) a.newCustomers += 1; }
    }
    if (missingCost) this.logger.warn(`${dayStr(day)}: ${missingCost} order line(s) had no variant costPrice and were costed at 0 — gross profit / PoAS / ROI are overstated`);

    const organic = await this.organicBaseline(day);
    const data: Prisma.MarketingMetricSnapshotCreateManyInput[] = [];
    for (const [k, a] of acc) {
      const [pl, campaignId] = k.split("|") as [string, string];
      const platform = pl === "ALL" ? null : (pl as AdPlatform);
      if (platform && a.spend.isZero() && a.orders === 0) continue;
      let iroas: Prisma.Decimal | null = null, mer: Prisma.Decimal | null = null;
      if (!platform) mer = ratio(a.revenue, a.spend);
      else if (!campaignId) iroas = await this.iroas(platform, day, a, organic);
      data.push({ date: day, platform, campaignId: campaignId || null, spend: a.spend, revenue: a.revenue, grossProfit: a.grossProfit, orders: a.orders, newCustomers: a.newCustomers, ...metricsOf(a), iroas, mer });
    }
    await this.prisma.$transaction([this.prisma.marketingMetricSnapshot.deleteMany({ where: { date: day } }), this.prisma.marketingMetricSnapshot.createMany({ data })]);
    this.logger.log(`computed ${data.length} metric rows for ${dayStr(day)} (spend ${acc.get("ALL|")?.spend.toFixed(2) ?? "0.00"}, revenue ${acc.get("ALL|")?.revenue.toFixed(2) ?? "0.00"})`);
  }

  /** 7-day (ending on `day`) organic conversion rate: orders with no ad platform / organic sessions. null when there is not enough data. */
  private async organicBaseline(day: Date): Promise<{ rate: Prisma.Decimal | null; organicOrders: number; organicSessions: number }> {
    const from = new Date(day.getTime() - 6 * DAY), to = new Date(day.getTime() + DAY);
    const [orders, sessions] = await Promise.all([
      this.prisma.order.findMany({ where: { paymentStatus: PaymentStatus.PAID, status: { not: OrderStatus.CANCELLED }, createdAt: { gte: from, lt: to } }, select: { utmSource: true, attribution: { select: { platform: true } } } }),
      this.prisma.visitorSession.findMany({ where: { startedAt: { gte: from, lt: to } }, select: { utmSource: true } }),
    ]);
    const organicOrders = orders.filter((o) => this.platformOf(o as OrderRow) === null).length;
    const organicSessions = sessions.filter((s) => platformOfSource(s.utmSource) === null).length;
    const rate = organicSessions >= MIN_ORGANIC_SESSIONS ? D(organicOrders).div(organicSessions) : null;
    this.logger.log(`${dayStr(day)} organic baseline (7d): ${organicOrders} orders / ${organicSessions} sessions → rate ${rate ? rate.toFixed(6) : "n/a (insufficient data)"}`);
    return { rate, organicOrders, organicSessions };
  }

  /**
   * Incremental ROAS = (platform revenue − what the same traffic would have earned organically) / spend, where
   * the organic estimate = organic conversion rate × that platform's sessions × the platform's average order value.
   */
  private async iroas(platform: AdPlatform, day: Date, a: Acc, organic: { rate: Prisma.Decimal | null }): Promise<Prisma.Decimal | null> {
    if (!organic.rate || a.spend.isZero() || a.orders === 0) return null;
    const sessions = (await this.prisma.visitorSession.findMany({ where: { startedAt: { gte: day, lt: new Date(day.getTime() + DAY) } }, select: { utmSource: true } })).filter((s) => platformOfSource(s.utmSource) === platform).length;
    if (sessions === 0) return null;
    const aov = a.revenue.div(a.orders);
    const incremental = a.revenue.sub(organic.rate.mul(sessions).mul(aov));
    return clamp(incremental.div(a.spend));
  }
}
const dayStr = (d: Date) => d.toISOString().slice(0, 10);
