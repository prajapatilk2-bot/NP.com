import { Injectable, NotFoundException } from "@nestjs/common";
import { OrderStatus, Prisma, PrismaClient, VisitorEventType } from "@nutropact/database";
import { CacheService, customer360Key } from "../../common/cache/cache.service";

const TTL_SECONDS = 300;
const DAY = 86_400_000;
const money = (d: Prisma.Decimal | number | null | undefined) => new Prisma.Decimal(d ?? 0).toFixed(2);

@Injectable()
export class Customer360Service {
  constructor(private readonly prisma: PrismaClient, private readonly cache: CacheService) {}

  /** Cached 5 min in Redis; invalidated on new orders, new events for the customer, and segment membership changes. */
  async get(customerId: string) {
    const cached = await this.cache.getJson<Awaited<ReturnType<Customer360Service["build"]>>>(customer360Key(customerId));
    if (cached) return cached;
    const data = await this.build(customerId);
    await this.cache.setJson(customer360Key(customerId), data, TTL_SECONDS);
    return data;
  }

  private async build(id: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, createdAt: true, marketingConsent: true, whatsappConsent: true, isEmailVerified: true, isPhoneVerified: true },
    });
    if (!customer) throw new NotFoundException("Customer not found");

    const [orders, orderItems, eventGroups, viewed, lastEvent, sessionAgg, deviceGroups, convertedSessions, wishlist, memberships, links] = await Promise.all([
      this.prisma.order.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, select: { orderNumber: true, createdAt: true, totalAmount: true, status: true, _count: { select: { items: true } } } }),
      this.prisma.orderItem.findMany({ where: { order: { customerId: id, status: { not: OrderStatus.CANCELLED } } }, select: { productId: true, name: true, quantity: true, order: { select: { createdAt: true } } } }),
      this.prisma.visitorEvent.groupBy({ by: ["eventType"], where: { customerId: id }, _count: { _all: true } }),
      this.prisma.visitorEvent.groupBy({ by: ["productId"], where: { customerId: id, eventType: VisitorEventType.PRODUCT_VIEW, productId: { not: null } }, _count: { _all: true }, orderBy: { _count: { productId: "desc" } }, take: 5 }),
      this.prisma.visitorEvent.findFirst({ where: { customerId: id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
      this.prisma.visitorSession.aggregate({ where: { customerId: id }, _count: { _all: true }, _avg: { pageCount: true } }),
      this.prisma.visitorSession.groupBy({ by: ["deviceType"], where: { customerId: id }, _count: { _all: true } }),
      this.prisma.visitorSession.count({ where: { customerId: id, isConverted: true } }),
      this.prisma.wishlistItem.findMany({ where: { customerId: id }, select: { productId: true } }),
      this.prisma.customerSegmentMembership.findMany({ where: { customerId: id, isActive: true, segment: { deletedAt: null } }, select: { joinedAt: true, segment: { select: { id: true, name: true } } }, orderBy: { joinedAt: "desc" } }),
      this.prisma.identityLink.findMany({ where: { customerId: id }, select: { anonymousId: true, linkedAt: true, linkMethod: true }, orderBy: { linkedAt: "desc" } }),
    ]);

    // ── stats ──
    const live = orders.filter((o) => o.status !== OrderStatus.CANCELLED);
    const delivered = live.filter((o) => o.status === OrderStatus.DELIVERED);
    const ltv = delivered.reduce((s, o) => s.add(o.totalAmount), new Prisma.Decimal(0));
    const liveTotal = live.reduce((s, o) => s.add(o.totalAmount), new Prisma.Decimal(0));
    const dates = live.map((o) => o.createdAt.getTime()).sort((a, b) => a - b);
    const gaps = dates.slice(1).map((t, i) => (t - (dates[i] as number)) / DAY);
    const lastOrderDate = dates.length ? new Date(dates[dates.length - 1] as number) : null;

    // ── top products by order frequency ──
    const byProduct = new Map<string, { name: string; times: number; last: Date }>();
    for (const i of orderItems) {
      const cur = byProduct.get(i.productId);
      if (!cur) byProduct.set(i.productId, { name: i.name, times: 1, last: i.order.createdAt });
      else { cur.times += 1; if (i.order.createdAt > cur.last) cur.last = i.order.createdAt; }
    }
    const topProducts = [...byProduct.entries()].sort((a, b) => b[1].times - a[1].times).slice(0, 5)
      .map(([productId, v]) => ({ productId, name: v.name, timesOrdered: v.times, lastOrderDate: v.last }));

    // ── browsing ──
    const count = (t: VisitorEventType) => eventGroups.find((g) => g.eventType === t)?._count._all ?? 0;
    const viewedIds = viewed.map((v) => v.productId as string);
    const viewedProducts = viewedIds.length ? await this.prisma.product.findMany({ where: { id: { in: viewedIds } }, select: { id: true, name: true } }) : [];

    // ── sessions ──
    const totalSessions = sessionAgg._count._all;
    const device = { mobile: 0, tablet: 0, desktop: 0 };
    for (const g of deviceGroups) if (g.deviceType && g.deviceType in device) device[g.deviceType as keyof typeof device] = g._count._all;

    return {
      profile: customer,
      stats: {
        lifetimeValue: money(ltv),
        totalOrders: live.length,
        averageOrderValue: money(live.length ? liveTotal.div(live.length) : 0),
        totalProductsOrdered: orderItems.reduce((s, i) => s + i.quantity, 0),
        firstOrderDate: dates.length ? new Date(dates[0] as number) : null,
        lastOrderDate,
        daysSinceLastOrder: lastOrderDate ? Math.floor((Date.now() - lastOrderDate.getTime()) / DAY) : null,
        averageDaysBetweenOrders: gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10 : null,
      },
      recentOrders: orders.slice(0, 5).map((o) => ({ orderNumber: o.orderNumber, createdAt: o.createdAt, total: money(o.totalAmount), status: o.status, itemCount: o._count.items })),
      topProducts,
      browsing: {
        totalPageViews: count(VisitorEventType.PAGE_VIEW),
        totalProductViews: count(VisitorEventType.PRODUCT_VIEW),
        totalSearches: count(VisitorEventType.SEARCH),
        mostViewedProducts: viewed.map((v) => ({ productId: v.productId as string, name: viewedProducts.find((p) => p.id === v.productId)?.name ?? null, viewCount: v._count._all })),
        lastActive: lastEvent?.createdAt ?? null,
      },
      sessions: {
        totalSessions,
        averagePageDepth: Math.round((sessionAgg._avg.pageCount ?? 0) * 10) / 10,
        conversionRate: totalSessions ? Math.round((convertedSessions / totalSessions) * 1000) / 10 : 0, // percent
        deviceBreakdown: device,
      },
      wishlist: wishlist.map((w) => w.productId),
      segments: memberships.map((m) => ({ id: m.segment.id, name: m.segment.name, joinedAt: m.joinedAt })),
      identityLinks: links,
    };
  }

  /** Interleaved orders + visitor events, newest first, keyset-paginated by timestamp. Not cached (it is paged). */
  async journey(customerId: string, limit: number, before?: Date) {
    const exists = await this.prisma.customer.count({ where: { id: customerId } });
    if (!exists) throw new NotFoundException("Customer not found");
    const createdAt = before ? { lt: before } : undefined;
    const types = [VisitorEventType.PRODUCT_VIEW, VisitorEventType.ADD_TO_CART, VisitorEventType.SEARCH, VisitorEventType.PURCHASE, VisitorEventType.PAGE_VIEW, VisitorEventType.CHECKOUT_STARTED, VisitorEventType.WISHLIST_ADD];
    const [events, orders] = await Promise.all([
      this.prisma.visitorEvent.findMany({ where: { customerId, eventType: { in: types }, ...(createdAt ? { createdAt } : {}) }, orderBy: { createdAt: "desc" }, take: limit + 1, select: { id: true, eventType: true, pageUrl: true, productId: true, properties: true, createdAt: true } }),
      this.prisma.order.findMany({ where: { customerId, ...(createdAt ? { createdAt } : {}) }, orderBy: { createdAt: "desc" }, take: limit + 1, select: { id: true, orderNumber: true, totalAmount: true, status: true, createdAt: true } }),
    ]);
    const ids = [...new Set(events.flatMap((e) => (e.productId ? [e.productId] : [])))];
    const products = ids.length ? await this.prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const name = (id: string | null) => (id ? products.find((p) => p.id === id)?.name ?? null : null);

    const merged = [
      ...events.map((e) => ({ kind: "event" as const, id: e.id, type: e.eventType, at: e.createdAt, productId: e.productId, productName: name(e.productId), pageUrl: e.pageUrl, query: typeof (e.properties as Record<string, unknown> | null)?.query === "string" ? ((e.properties as Record<string, unknown>).query as string) : null })),
      ...orders.map((o) => ({ kind: "order" as const, id: o.id, type: "ORDER_PLACED", at: o.createdAt, orderNumber: o.orderNumber, total: money(o.totalAmount), status: o.status })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());
    const page = merged.slice(0, limit);
    return { items: page, nextBefore: merged.length > limit ? (page[page.length - 1]?.at ?? null) : null };
  }
}
