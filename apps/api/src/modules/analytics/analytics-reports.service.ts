import { Injectable } from "@nestjs/common";
import { OrderStatus, PaymentStatus, Prisma, PrismaClient, VisitorEventType } from "@nutropact/database";
import type { RevenueQueryDto, TopProductsQueryDto, TrafficQueryDto } from "./dto/analytics.dto";

const DAY = 86_400_000;
const days = (p: string) => Number.parseInt(p, 10);
const pct = (num: number, den: number) => `${den > 0 ? ((num / den) * 100).toFixed(1) : "0.0"}%`;
const money = (d: Prisma.Decimal | number | null | undefined) => new Prisma.Decimal(d ?? 0).toFixed(2);

/** UTC midnight of the date. */
const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
/** Monday (UTC) of the date's week. */
const startOfWeek = (d: Date) => { const s = startOfDay(d); return new Date(s.getTime() - ((s.getUTCDay() + 6) % 7) * DAY); };
const startOfMonth = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const key = (d: Date) => d.toISOString().slice(0, 10);

/** Revenue-bearing orders: not cancelled and actually paid. */
const REVENUE_WHERE = { status: { not: OrderStatus.CANCELLED }, paymentStatus: PaymentStatus.PAID } satisfies Prisma.OrderWhereInput;

/** Read-only reports. Everything uses the Prisma query API; aggregation of bucketed series happens in memory. */
@Injectable()
export class AnalyticsReportsService {
  constructor(private readonly prisma: PrismaClient) {}

  async overview(period: string) {
    const since = new Date(Date.now() - days(period) * DAY);
    const [orders, newCustomers, sessions, converted] = await Promise.all([
      this.prisma.order.aggregate({ where: { ...REVENUE_WHERE, createdAt: { gte: since } }, _sum: { totalAmount: true }, _count: { _all: true } }),
      this.prisma.customer.count({ where: { createdAt: { gte: since } } }),
      this.prisma.visitorSession.count({ where: { startedAt: { gte: since } } }),
      this.prisma.visitorSession.count({ where: { startedAt: { gte: since }, isConverted: true } }),
    ]);
    const revenue = new Prisma.Decimal(orders._sum.totalAmount ?? 0);
    const orderCount = orders._count._all;
    return {
      period, revenue: money(revenue), orders: orderCount, newCustomers, sessions,
      averageOrderValue: money(orderCount ? revenue.div(orderCount) : 0),
      conversionRate: pct(converted, sessions),
    };
  }

  async revenue(q: RevenueQueryDto) {
    const now = new Date();
    const since = startOfDay(new Date(now.getTime() - (days(q.period) - 1) * DAY));
    const bucket = q.groupBy === "month" ? startOfMonth : q.groupBy === "week" ? startOfWeek : startOfDay;
    const rows = await this.prisma.order.findMany({ where: { ...REVENUE_WHERE, createdAt: { gte: since } }, select: { createdAt: true, totalAmount: true } });

    const buckets = new Map<string, { revenue: Prisma.Decimal; orderCount: number }>();
    // Pre-fill so charts show zero-revenue periods instead of gaps.
    for (let t = bucket(since); t <= now; t = q.groupBy === "month" ? new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1)) : new Date(t.getTime() + (q.groupBy === "week" ? 7 : 1) * DAY)) {
      buckets.set(key(t), { revenue: new Prisma.Decimal(0), orderCount: 0 });
    }
    for (const r of rows) {
      const b = buckets.get(key(bucket(r.createdAt)));
      if (b) { b.revenue = b.revenue.add(r.totalAmount); b.orderCount += 1; }
    }
    return [...buckets.entries()].map(([date, b]) => ({ date, revenue: money(b.revenue), orderCount: b.orderCount, averageOrderValue: money(b.orderCount ? b.revenue.div(b.orderCount) : 0) }));
  }

  async funnel() {
    const since = new Date(Date.now() - 30 * DAY);
    const types = [VisitorEventType.PAGE_VIEW, VisitorEventType.PRODUCT_VIEW, VisitorEventType.ADD_TO_CART, VisitorEventType.CHECKOUT_STARTED, VisitorEventType.PURCHASE];
    const groups = await this.prisma.visitorEvent.groupBy({ by: ["eventType"], where: { eventType: { in: types }, createdAt: { gte: since } }, _count: { _all: true } });
    const n = (t: VisitorEventType) => groups.find((g) => g.eventType === t)?._count._all ?? 0;
    const [pv, prod, cart, co, buy] = types.map(n) as [number, number, number, number, number];
    return {
      pageViews: pv, productViews: prod, addToCart: cart, checkoutStarted: co, purchases: buy,
      pageViewToProductView: pct(prod, pv), productViewToCart: pct(cart, prod), cartToCheckout: pct(co, cart), checkoutToPurchase: pct(buy, co), overallConversion: pct(buy, pv),
    };
  }

  async topProducts(q: TopProductsQueryDto) {
    const since = new Date(Date.now() - days(q.period) * DAY);
    let ranked: { productId: string; count?: number; revenue?: string }[];
    if (q.metric === "views") {
      const g = await this.prisma.visitorEvent.groupBy({ by: ["productId"], where: { eventType: VisitorEventType.PRODUCT_VIEW, productId: { not: null }, createdAt: { gte: since } }, _count: { _all: true }, orderBy: { _count: { productId: "desc" } }, take: q.limit });
      ranked = g.map((r) => ({ productId: r.productId as string, count: r._count._all }));
    } else {
      const g = await this.prisma.orderItem.groupBy({ by: ["productId"], where: { order: { ...REVENUE_WHERE, createdAt: { gte: since } } }, _sum: { quantity: true, totalAmount: true }, orderBy: q.metric === "purchases" ? { _sum: { quantity: "desc" } } : { _sum: { totalAmount: "desc" } }, take: q.limit });
      ranked = g.map((r) => ({ productId: r.productId, count: r._sum.quantity ?? 0, revenue: money(r._sum.totalAmount) }));
    }
    const products = await this.prisma.product.findMany({ where: { id: { in: ranked.map((r) => r.productId) } }, select: { id: true, name: true } });
    return ranked.map((r) => ({ productId: r.productId, name: products.find((p) => p.id === r.productId)?.name ?? "(deleted product)", ...(q.metric === "revenue" ? { revenue: r.revenue } : { count: r.count }) }));
  }

  async trafficSources(q: TrafficQueryDto) {
    const since = new Date(Date.now() - days(q.period) * DAY);
    const sessions = await this.prisma.visitorSession.findMany({ where: { startedAt: { gte: since } }, select: { utmSource: true, isConverted: true, conversionOrderId: true } });
    const orderIds = sessions.flatMap((s) => (s.conversionOrderId ? [s.conversionOrderId] : []));
    const orders = orderIds.length ? await this.prisma.order.findMany({ where: { id: { in: orderIds }, ...REVENUE_WHERE }, select: { id: true, totalAmount: true } }) : [];
    const total = new Map(orders.map((o) => [o.id, o.totalAmount]));

    const agg = new Map<string, { sessions: number; conversions: number; revenue: Prisma.Decimal }>();
    for (const s of sessions) {
      const src = s.utmSource ?? "Direct";
      const a = agg.get(src) ?? { sessions: 0, conversions: 0, revenue: new Prisma.Decimal(0) };
      a.sessions += 1;
      if (s.isConverted) a.conversions += 1;
      const amt = s.conversionOrderId ? total.get(s.conversionOrderId) : undefined;
      if (amt) a.revenue = a.revenue.add(amt);
      agg.set(src, a);
    }
    return [...agg.entries()].map(([source, a]) => ({ source, sessions: a.sessions, conversions: a.conversions, revenue: money(a.revenue) })).sort((a, b) => b.sessions - a.sessions);
  }

  /** Order-level UTM attribution (last 30 days, cancelled orders excluded). Values come only from URL params captured at order time. */
  async utmSources() {
    const since = new Date(Date.now() - 30 * DAY);
    const orders = await this.prisma.order.findMany({
      where: { createdAt: { gte: since }, status: { not: OrderStatus.CANCELLED } },
      select: { totalAmount: true, utmSource: true, utmMedium: true, utmCampaign: true },
    });
    const PAID = new Set(["cpc", "ppc", "paid", "paid_social", "paidsocial", "paid-social", "cpm", "display", "paid_search", "retargeting", "ads"]);
    const bySource = new Map<string, { orders: number; revenue: number }>(), byCampaign = new Map<string, { orders: number; revenue: number }>();
    const split = { organic: { orders: 0, revenue: 0 }, paid: { orders: 0, revenue: 0 } };
    const bump = (m: Map<string, { orders: number; revenue: number }>, k: string, amt: number) => { const a = m.get(k) ?? { orders: 0, revenue: 0 }; a.orders += 1; a.revenue += amt; m.set(k, a); };
    for (const o of orders) {
      const amt = Number(o.totalAmount);
      if (o.utmSource) bump(bySource, o.utmSource, amt);
      if (o.utmCampaign) bump(byCampaign, o.utmCampaign, amt);
      const bucket = o.utmMedium && PAID.has(o.utmMedium.toLowerCase()) ? split.paid : split.organic;
      bucket.orders += 1; bucket.revenue += amt;
    }
    const top = (m: Map<string, { orders: number; revenue: number }>, by: "orders" | "revenue", key: string) =>
      [...m.entries()].map(([k, v]) => ({ [key]: k, orders: v.orders, revenue: Math.round(v.revenue * 100) / 100 })).sort((a, b) => (b as any)[by] - (a as any)[by]).slice(0, 10);
    return {
      topSources: top(bySource, "orders", "source"), topCampaigns: top(byCampaign, "revenue", "campaign"),
      organicVsPaid: { organic: { orders: split.organic.orders, revenue: Math.round(split.organic.revenue * 100) / 100 }, paid: { orders: split.paid.orders, revenue: Math.round(split.paid.revenue * 100) / 100 } },
      totalOrders: orders.length,
    };
  }

  /** 8 weekly signup cohorts. weekN = % of the cohort that placed an order in week N after signup week (week0 = 100% by definition: acquired). null = week not reached yet. */
  async cohorts() {
    const thisWeek = startOfWeek(new Date());
    const starts = Array.from({ length: 8 }, (_, i) => new Date(thisWeek.getTime() - (7 - i) * 7 * DAY));
    const first = starts[0] as Date;
    const customers = await this.prisma.customer.findMany({ where: { createdAt: { gte: first } }, select: { id: true, createdAt: true } });
    const orders = customers.length
      ? await this.prisma.order.findMany({ where: { customerId: { in: customers.map((c) => c.id) }, status: { not: OrderStatus.CANCELLED }, createdAt: { gte: first } }, select: { customerId: true, createdAt: true } })
      : [];
    const cohortOf = new Map(customers.map((c) => [c.id, startOfWeek(c.createdAt).getTime()]));
    const active = new Map<string, Set<string>>(); // `${cohortStart}:${week}` → customers who ordered

    for (const o of orders) {
      if (!o.customerId) continue;
      const cs = cohortOf.get(o.customerId);
      if (cs === undefined) continue;
      const w = Math.floor((startOfWeek(o.createdAt).getTime() - cs) / (7 * DAY));
      if (w < 1 || w > 7) continue; // week 0 is the acquisition week
      const k = `${cs}:${w}`;
      (active.get(k) ?? active.set(k, new Set()).get(k))?.add(o.customerId);
    }
    return starts.map((start, i) => {
      const acquired = customers.filter((c) => cohortOf.get(c.id) === start.getTime()).length;
      const row: Record<string, number | string | null> = { cohortWeek: key(start), customersAcquired: acquired, week0: acquired ? 100 : null };
      for (let w = 1; w <= 7; w++) {
        const reached = i + w <= 7; // cohort i has (7 - i) full weeks after its own
        row[`week${w}`] = !reached || !acquired ? null : Math.round(((active.get(`${start.getTime()}:${w}`)?.size ?? 0) / acquired) * 1000) / 10;
      }
      return row;
    });
  }
}
