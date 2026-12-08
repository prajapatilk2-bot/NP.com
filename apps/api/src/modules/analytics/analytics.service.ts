import { InjectQueue } from "@nestjs/bull";
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AdPlatform, Prisma, PrismaClient, VisitorEventType } from "@nutropact/database";
import type { Queue } from "bull";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { hmacSha256 } from "../../common/utils/crypto.util";
import { toJson } from "../../common/utils/json.util";
import { ANALYTICS_ATTEMPTS, ANALYTICS_QUEUE, AnalyticsJobData } from "./analytics.constants";
import { CacheService, customer360Key } from "../../common/cache/cache.service";
import { IntegrationsService } from "../integrations/integrations.service";
import type { EventsQueryDto, IngestEventDto, SessionsQueryDto } from "./dto/analytics.dto";

const LIVE_WINDOW_MS = 5 * 60_000;

export const deviceTypeOf = (ua?: string | null): string | null => {
  if (!ua) return null;
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) return "tablet";
  if (/mobi|iphone|ipod|android|blackberry|opera mini/i.test(ua)) return "mobile";
  return "desktop";
};

export const browserOf = (ua?: string | null): string | null => {
  if (!ua) return null;
  if (/edg(e|a|ios)?\//i.test(ua)) return "Edge";
  if (/opr\/|opera/i.test(ua)) return "Opera";
  if (/firefox|fxios/i.test(ua)) return "Firefox";
  if (/chrome|crios/i.test(ua)) return "Chrome";
  if (/safari/i.test(ua)) return "Safari";
  return "Other";
};

/** Path only (no query/hash), so tokens in URLs never end up in the live view. */
const pathOf = (url: string): string => {
  try {
    return new URL(url, "http://local").pathname.slice(0, 500);
  } catch {
    return url.split(/[?#]/)[0]?.slice(0, 500) ?? "/";
  }
};

const utmOf = (url: string) => {
  try {
    const sp = new URL(url, "http://local").searchParams;
    const g = (k: string) => sp.get(k)?.slice(0, 200) || null;
    return { utmSource: g("utm_source"), utmMedium: g("utm_medium"), utmCampaign: g("utm_campaign"), utmContent: g("utm_content"), utmTerm: g("utm_term") };
  } catch {
    return { utmSource: null, utmMedium: null, utmCampaign: null, utmContent: null, utmTerm: null };
  }
};

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    private readonly cache: CacheService,
    @InjectQueue(ANALYTICS_QUEUE) private readonly queue: Queue<AnalyticsJobData>,
    private readonly integrations: IntegrationsService,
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
  ingest(dto: IngestEventDto, meta: { ip?: string; userAgent?: string; customerId?: string; adCookies?: { fbp?: string; fbc?: string; ttclid?: string } | null }): void {
    // Heartbeat (storefront keep-alive): no event row, no queue job, no ad-platform forwarding, no pageCount/eventCount change.
    // It only moves lastSeenAt/currentPage on a session that already exists, keeping the visitor inside the live window.
    if (dto.properties?.heartbeat === true) {
      void this.prisma.visitorSession
        .updateMany({ where: { sessionId: dto.sessionId }, data: { lastSeenAt: new Date(), currentPage: pathOf(dto.pageUrl.slice(0, 2048)) } })
        .catch((e: Error) => this.logger.warn(`heartbeat update failed: ${e.message}`));
      return;
    }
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
      // Ad platforms (Meta / Google / TikTok): consented visitors only, fire-and-forget, never throws; skips unconfigured platforms.
      this.integrations.fromVisitorEvent({
        eventType: dto.eventType, eventId: dto.eventId, anonymousId: dto.anonymousId, sessionId: dto.sessionId, pageUrl: dto.pageUrl, productId: dto.productId, orderId: dto.orderId,
        properties: dto.properties, consentGiven: consent, customerId: job.customerId, ip: meta.ip, userAgent: meta.userAgent, adCookies: meta.adCookies,
      });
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

    const [pageViewsToday, ordersToday, revenue, active, top, sessionsToday, newCustomersToday] = await Promise.all([
      this.prisma.visitorEvent.count({ where: { eventType: VisitorEventType.PAGE_VIEW, createdAt: { gte: startOfDay } } }),
      this.prisma.order.count({ where: { createdAt: { gte: startOfDay }, status: { not: "CANCELLED" } } }),
      this.prisma.payment.aggregate({ where: { status: "CAPTURED", capturedAt: { gte: startOfDay } }, _sum: { amount: true } }),
      this.prisma.visitorSession.count({ where: { lastSeenAt: { gte: thirtyMinAgo } } }),
      this.prisma.visitorEvent.groupBy({ by: ["productId"], where: { productId: { not: null }, createdAt: { gte: sevenDaysAgo } }, _count: { _all: true }, orderBy: { _count: { productId: "desc" } }, take: 10 }),
      this.prisma.visitorSession.count({ where: { startedAt: { gte: startOfDay } } }),
      this.prisma.customer.count({ where: { createdAt: { gte: startOfDay } } }),
    ]);

    const ids = top.map((t) => t.productId).filter((id): id is string => !!id);
    const products = await this.prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, slug: true } });
    return {
      pageViewsToday,
      ordersToday,
      revenueToday: new Prisma.Decimal(revenue._sum.amount ?? 0).toFixed(2), // gross captured payments today
      activeVisitorsLast30min: active,
      sessionsToday,
      newCustomersToday,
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
    let customerId = job.customerId;
    try {
      await this.prisma.visitorEvent.create({ data });
    } catch (e) {
      // Unknown productId / customerId (FK violation): keep the event, drop the dangling reference.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
        await this.prisma.visitorEvent.create({ data: { ...data, productId: null, customerId: null } });
        customerId = null;
      } else {
        throw e;
      }
    }
    // Session roll-up and cache invalidation are best-effort: they never fail (or retry) the event itself.
    await this.upsertSession({ ...job, customerId });
    await this.recordCampaignEvent(job, customerId);
    if (customerId) await this.cache.del(customer360Key(customerId));
  }

  /**
   * Ad tracking: CAMPAIGN_IMPRESSION writes an impression-log row (used for frequency caps and view-through attribution) and
   * bumps the campaign/creative counters; CAMPAIGN_CLICK bumps the click counters. Only real events move these numbers.
   * Never throws.
   */
  private async recordCampaignEvent(job: AnalyticsJobData, customerId: string | null): Promise<void> {
    try {
      const isImpression = job.eventType === VisitorEventType.CAMPAIGN_IMPRESSION;
      if (!isImpression && job.eventType !== VisitorEventType.CAMPAIGN_CLICK) return;
      const p = job.properties ?? {};
      const campaignId = typeof p.campaignId === "string" && p.campaignId.length <= 64 ? p.campaignId : null;
      if (!campaignId || !(await this.prisma.adCampaign.count({ where: { id: campaignId } }))) return;
      const rawCreative = typeof p.creativeId === "string" && p.creativeId.length <= 64 ? p.creativeId : null;
      const creativeId = rawCreative && (await this.prisma.adCreative.count({ where: { id: rawCreative } })) ? rawCreative : null;
      const platform = typeof p.platform === "string" && (Object.values(AdPlatform) as string[]).includes(p.platform) ? (p.platform as AdPlatform) : AdPlatform.INTERNAL;
      const field = isImpression ? "impressions" : "clicks";
      await this.prisma.$transaction([
        ...(isImpression ? [this.prisma.campaignImpressionLog.create({ data: { campaignId, creativeId, anonymousId: job.anonymousId, customerId, platform, impressedAt: new Date(job.occurredAt) } })] : []),
        this.prisma.adCampaign.update({ where: { id: campaignId }, data: { [field]: { increment: 1 } } }),
        ...(creativeId ? [this.prisma.adCreative.update({ where: { id: creativeId }, data: { [field]: { increment: 1 } } })] : []),
      ]);
    } catch (e) {
      this.logger.error(`campaign event tracking failed: ${(e as Error).message}`);
    }
  }

  /**
   * Keeps one VisitorSession row per sessionId. Runs inside the queue worker (never on the request path) and never throws.
   * Device / browser come from the user agent, which is only present when the visitor consented to analytics.
   */
  async upsertSession(job: AnalyticsJobData): Promise<void> {
    try {
      const at = new Date(job.occurredAt);
      const isPage = job.eventType === VisitorEventType.PAGE_VIEW;
      const referrer = typeof job.properties?.referrer === "string" && job.properties.referrer ? job.properties.referrer.slice(0, 500) : null;
      const currentPage = pathOf(job.pageUrl);
      const purchase = job.eventType === VisitorEventType.PURCHASE ? { isConverted: true, conversionOrderId: job.orderId } : {};
      const common = { lastSeenAt: at, currentPage, ...(job.consentGiven ? { consentGiven: true } : {}), ...purchase };
      const write = () => this.prisma.visitorSession.upsert({
        where: { sessionId: job.sessionId },
        create: {
          sessionId: job.sessionId, anonymousId: job.anonymousId, startedAt: at, ...common,
          pageCount: isPage ? 1 : 0, eventCount: 1, referrer, ...utmOf(job.pageUrl),
          deviceType: deviceTypeOf(job.userAgent), browser: browserOf(job.userAgent), customerId: job.customerId,
        },
        update: { ...common, eventCount: { increment: 1 }, ...(isPage ? { pageCount: { increment: 1 } } : {}) },
      });
      try {
        await write();
      } catch (e) {
        // Two workers creating the same session at once: the loser retries as a plain update.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") await write();
        else throw e;
      }
      if (job.customerId) {
        await this.prisma.visitorSession.updateMany({ where: { sessionId: job.sessionId, customerId: null }, data: { customerId: job.customerId } });
      }
    } catch (e) {
      this.logger.error(`session upsert failed: ${(e as Error).message}`);
    }
  }

  // ── live visitors ───────────────────────────────────────────────────────

  async liveCount(): Promise<{ count: number }> {
    return { count: await this.prisma.visitorSession.count({ where: { lastSeenAt: { gt: new Date(Date.now() - LIVE_WINDOW_MS) } } }) };
  }

  /** Sessions seen in the last 5 minutes, newest first (max 100). */
  async live() {
    const where = { lastSeenAt: { gt: new Date(Date.now() - LIVE_WINDOW_MS) } };
    const [count, rows] = await Promise.all([
      this.prisma.visitorSession.count({ where }),
      this.prisma.visitorSession.findMany({
        where, orderBy: { lastSeenAt: "desc" }, take: 100,
        select: { sessionId: true, anonymousId: true, customerId: true, currentPage: true, deviceType: true, startedAt: true, lastSeenAt: true, pageCount: true, isConverted: true, utmSource: true, utmMedium: true, referrer: true, customer: { select: { id: true, firstName: true, lastName: true } } },
      }),
    ]);
    return { count, sessions: rows };
  }

  async sessions(q: SessionsQueryDto) {
    const where: Prisma.VisitorSessionWhereInput = {
      ...(q.isConverted !== undefined ? { isConverted: q.isConverted } : {}),
      ...(q.deviceType ? { deviceType: q.deviceType } : {}),
      ...(q.hasCustomer !== undefined ? { customerId: q.hasCustomer ? { not: null } : null } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.anonymousId ? { anonymousId: q.anonymousId } : {}),
      ...(q.dateFrom || q.dateTo ? { startedAt: { ...(q.dateFrom ? { gte: q.dateFrom } : {}), ...(q.dateTo ? { lte: q.dateTo } : {}) } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.visitorSession.findMany({
        where, ...skipTake(q), orderBy: { startedAt: "desc" },
        select: { sessionId: true, anonymousId: true, customerId: true, startedAt: true, lastSeenAt: true, pageCount: true, eventCount: true, deviceType: true, browser: true, utmSource: true, utmMedium: true, utmCampaign: true, referrer: true, isConverted: true, currentPage: true },
      }),
      this.prisma.visitorSession.count({ where }),
    ]);
    return paginated(rows, total, q);
  }
}
