import { InjectQueue } from "@nestjs/bull";
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, PrismaClient, VisitorEventType } from "@nutropact/database";
import type { Queue } from "bull";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { hmacSha256 } from "../../common/utils/crypto.util";
import { toJson } from "../../common/utils/json.util";
import { ANALYTICS_ATTEMPTS, ANALYTICS_QUEUE, AnalyticsJobData } from "./analytics.constants";
import type { EventsQueryDto, IngestEventDto } from "./dto/analytics.dto";

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    @InjectQueue(ANALYTICS_QUEUE) private readonly queue: Queue<AnalyticsJobData>,
  ) {
    // Queue connection errors must never crash the process or surface to callers.
    let lastLogged = 0;
    this.queue.on("error", (e: Error) => {
      if (Date.now() - lastLogged < 30_000) return; // Redis outages emit many errors; log at most every 30s
      lastLogged = Date.now();
      this.logger.warn(`analytics queue error (further errors suppressed for 30s): ${e.message}`);
    });
  }

  /**
   * Fire-and-forget. This method is synchronous, never awaits Redis and never throws,
   * so cart/checkout/storefront latency and availability are unaffected by analytics.
   */
  ingest(dto: IngestEventDto, meta: { ip?: string; userAgent?: string; customerId?: string }): void {
    let job: AnalyticsJobData | undefined;
    try {
      const consent = dto.consentGiven;
      job = {
        anonymousId: dto.anonymousId, sessionId: dto.sessionId,
        customerId: consent ? meta.customerId ?? null : null, // only link to an account with consent
        eventType: dto.eventType, pageUrl: dto.pageUrl.slice(0, 2048),
        productId: dto.productId ?? null, orderId: dto.orderId ?? null,
        properties: dto.properties ?? {}, consentGiven: consent,
        ipHash: consent && meta.ip ? this.hashIp(meta.ip) : null, // raw IP is never stored
        userAgent: consent ? meta.userAgent?.slice(0, 500) ?? null : null,
        occurredAt: new Date().toISOString(),
      };
      const status = (this.queue.client as { status?: string } | undefined)?.status;
      if (status && status !== "ready") {
        this.fallbackLog(job, `queue not ready (${status})`);
        return;
      }
      void this.queue
        .add(job, { attempts: ANALYTICS_ATTEMPTS, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: true, removeOnFail: false })
        .catch((e: Error) => this.fallbackLog(job as AnalyticsJobData, e.message));
    } catch (e) {
      this.fallbackLog(job, (e as Error).message);
    }
  }

  private fallbackLog(job: AnalyticsJobData | undefined, reason: string) {
    // Events are logged (not lost silently) but never escalate to an error response.
    this.logger.warn(`analytics event not queued (${reason}): ${JSON.stringify(job ?? {})}`);
  }

  /** HMAC-SHA256 with a server-side salt so hashes can't be reversed by enumerating IPv4 space. */
  private hashIp(ip: string): string {
    return hmacSha256(this.config.get<string>("app.analyticsIpSalt") ?? "", ip);
  }

  // ── admin ───────────────────────────────────────────────────────────────

  async summary() {
    const now = new Date();
    const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0); // server-local midnight
    const thirtyMinAgo = new Date(now.getTime() - 30 * 60_000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);

    const [pageViewsToday, ordersToday, revenue, active, top] = await Promise.all([
      this.prisma.visitorEvent.count({ where: { eventType: VisitorEventType.PAGE_VIEW, createdAt: { gte: startOfDay } } }),
      this.prisma.order.count({ where: { createdAt: { gte: startOfDay }, status: { not: "CANCELLED" } } }),
      this.prisma.payment.aggregate({ where: { status: "CAPTURED", capturedAt: { gte: startOfDay } }, _sum: { amount: true } }),
      this.prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(DISTINCT "sessionId") AS n FROM "VisitorEvent" WHERE "createdAt" >= ${thirtyMinAgo}`,
      this.prisma.visitorEvent.groupBy({ by: ["productId"], where: { productId: { not: null }, createdAt: { gte: sevenDaysAgo } }, _count: { _all: true }, orderBy: { _count: { productId: "desc" } }, take: 10 }),
    ]);

    const ids = top.map((t) => t.productId).filter((id): id is string => !!id);
    const products = await this.prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, slug: true } });
    return {
      pageViewsToday,
      ordersToday,
      revenueToday: new Prisma.Decimal(revenue._sum.amount ?? 0).toFixed(2), // gross captured payments today
      activeVisitorsLast30min: Number(active[0]?.n ?? 0),
      topProducts: top.map((t) => ({ productId: t.productId, name: products.find((p) => p.id === t.productId)?.name ?? null, slug: products.find((p) => p.id === t.productId)?.slug ?? null, events: t._count._all })),
    };
  }

  async events(q: EventsQueryDto) {
    const where: Prisma.VisitorEventWhereInput = {
      ...(q.eventType ? { eventType: q.eventType } : {}),
      ...(q.anonymousId ? { anonymousId: q.anonymousId } : {}),
      ...(q.sessionId ? { sessionId: q.sessionId } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.productId ? { productId: q.productId } : {}),
      ...(q.dateFrom || q.dateTo ? { createdAt: { ...(q.dateFrom ? { gte: q.dateFrom } : {}), ...(q.dateTo ? { lte: q.dateTo } : {}) } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.visitorEvent.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" }, omit: { ipHash: true } }),
      this.prisma.visitorEvent.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  /** Used by the worker. */
  async persist(job: AnalyticsJobData) {
    const data: Prisma.VisitorEventUncheckedCreateInput = {
      anonymousId: job.anonymousId, sessionId: job.sessionId, customerId: job.customerId, eventType: job.eventType as VisitorEventType,
      pageUrl: job.pageUrl, productId: job.productId, orderId: job.orderId, properties: toJson(job.properties),
      consentGiven: job.consentGiven, ipHash: job.ipHash, userAgent: job.userAgent, createdAt: new Date(job.occurredAt),
    };
    try {
      await this.prisma.visitorEvent.create({ data });
    } catch (e) {
      // Unknown productId / customerId (FK violation): keep the event, drop the dangling reference.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
        await this.prisma.visitorEvent.create({ data: { ...data, productId: null, customerId: null } });
        return;
      }
      throw e;
    }
  }
}
