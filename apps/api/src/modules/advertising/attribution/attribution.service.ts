import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform, AttributionModel, CampaignObjective, OrderStatus, Prisma, PrismaClient, VisitorEventType } from "@nutropact/database";
import { paginated, skipTake } from "../../../common/dto/pagination.dto";
import { CacheService, customer360Key } from "../../../common/cache/cache.service";
import type { AttributionQueryDto } from "../dto/advertising.dto";

const DAY = 86_400_000;
const MAX_WINDOW_DAYS = 90; // the campaign setting caps at 90; each candidate is then checked against its own window
const COUNTED: OrderStatus[] = [OrderStatus.CONFIRMED, OrderStatus.PROCESSING, OrderStatus.SHIPPED, OrderStatus.DELIVERED];
const PLATFORMS = Object.values(AdPlatform) as string[];

interface Candidate { campaignId: string; creativeId: string | null; platform: AdPlatform | null; at: Date }

@Injectable()
export class AttributionService {
  private readonly logger = new Logger(AttributionService.name);
  constructor(private readonly prisma: PrismaClient, private readonly cache: CacheService) {}

  /** Fire-and-forget wrapper for request handlers. */
  attributeInBackground(orderId: string, ctx: { customerId?: string; anonymousId?: string; platform?: AdPlatform } = {}): void {
    void this.attributeConversion(orderId, ctx);
  }

  /**
   * Attributes a confirmed order to a campaign, but ONLY when there is a real recorded click (LAST_CLICK) or, failing
   * that, a real recorded impression (VIEW_THROUGH) inside the campaign's attribution window. Otherwise nothing is written.
   * Never throws. Idempotent per order.
   */
  async attributeConversion(orderId: string, ctx: { customerId?: string; anonymousId?: string; platform?: AdPlatform } = {}): Promise<"attributed" | "none" | "skipped" | "error"> {
    try {
      if (await this.prisma.conversionAttribution.count({ where: { orderId } })) return "skipped";
      const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { id: true, customerId: true, status: true, totalAmount: true, createdAt: true, metadata: true } });
      if (!order || !COUNTED.includes(order.status)) return "skipped";

      const customerId = ctx.customerId ?? order.customerId ?? undefined;
      const meta = (order.metadata ?? {}) as { anonymousId?: unknown };
      const anonIds = new Set<string>();
      for (const a of [ctx.anonymousId, typeof meta.anonymousId === "string" ? meta.anonymousId : undefined]) if (a) anonIds.add(a);
      if (customerId) for (const l of await this.prisma.identityLink.findMany({ where: { customerId }, select: { anonymousId: true } })) anonIds.add(l.anonymousId);
      const who = [...(customerId ? [{ customerId }] : []), ...(anonIds.size ? [{ anonymousId: { in: [...anonIds] } }] : [])];
      if (!who.length) return "none";

      const since = new Date(order.createdAt.getTime() - MAX_WINDOW_DAYS * DAY);
      // 1-2. clicks (VisitorEvent CAMPAIGN_CLICK) and impressions logged before the order was placed
      const [clickEvents, impressions] = await Promise.all([
        this.prisma.visitorEvent.findMany({ where: { eventType: VisitorEventType.CAMPAIGN_CLICK, OR: who, createdAt: { gte: since, lte: order.createdAt } }, orderBy: { createdAt: "desc" }, take: 50, select: { createdAt: true, properties: true } }),
        this.prisma.campaignImpressionLog.findMany({ where: { OR: who, impressedAt: { gte: since, lte: order.createdAt } }, orderBy: { impressedAt: "desc" }, take: 50 }),
      ]);
      const clicks: Candidate[] = clickEvents.flatMap((e) => {
        const p = (e.properties ?? {}) as { campaignId?: unknown; creativeId?: unknown; platform?: unknown };
        return typeof p.campaignId === "string" ? [{ campaignId: p.campaignId, creativeId: typeof p.creativeId === "string" ? p.creativeId : null, platform: typeof p.platform === "string" && PLATFORMS.includes(p.platform) ? (p.platform as AdPlatform) : null, at: e.createdAt }] : [];
      });
      const views: Candidate[] = impressions.map((i) => ({ campaignId: i.campaignId, creativeId: i.creativeId, platform: i.platform, at: i.impressedAt }));

      const ids = [...new Set([...clicks, ...views].map((c) => c.campaignId))];
      if (!ids.length) return "none";
      const campaigns = new Map((await this.prisma.adCampaign.findMany({ where: { id: { in: ids } }, select: { id: true, objective: true, attributionWindowDays: true } })).map((c) => [c.id, c]));
      const inWindow = (c: Candidate) => { const camp = campaigns.get(c.campaignId); return !!camp && order.createdAt.getTime() - c.at.getTime() <= camp.attributionWindowDays * DAY; };

      // 3-4. LAST_CLICK first (candidates are newest first), then VIEW_THROUGH
      const click = clicks.find(inWindow);
      const view = click ? undefined : views.find(inWindow);
      const hit = click ?? view;
      if (!hit) return "none"; // nothing real inside the window: no record

      const model = click ? AttributionModel.LAST_CLICK : AttributionModel.VIEW_THROUGH;
      const campaign = campaigns.get(hit.campaignId) as { id: string; objective: CampaignObjective };
      // Only keep a creative reference that actually exists.
      const creativeId = hit.creativeId && (await this.prisma.adCreative.count({ where: { id: hit.creativeId } })) ? hit.creativeId : null;
      const revenue = new Prisma.Decimal(order.totalAmount);

      await this.prisma.$transaction(async (tx) => {
        await tx.conversionAttribution.create({
          data: {
            orderId, campaignId: campaign.id, creativeId, customerId: customerId ?? null, anonymousId: [...anonIds][0] ?? null, platform: hit.platform ?? ctx.platform ?? null,
            attributionModel: model, orderRevenue: revenue, ...(click ? { clickedAt: click.at } : { impressedAt: hit.at }),
          },
        });
        await tx.adCampaign.update({ where: { id: campaign.id }, data: { conversions: { increment: 1 }, revenue: { increment: revenue } } });
        if (creativeId) await tx.adCreative.update({ where: { id: creativeId }, data: { conversions: { increment: 1 }, revenue: { increment: revenue } } });
        // A purchaser stops seeing acquisition-style campaigns.
        if (customerId && campaign.objective !== CampaignObjective.REPEAT_PURCHASE && !(await tx.campaignExclusion.count({ where: { campaignId: campaign.id, customerId, reason: "purchased" } }))) {
          await tx.campaignExclusion.create({ data: { campaignId: campaign.id, customerId, reason: "purchased" } });
        }
      });
      if (customerId) await this.cache.del(customer360Key(customerId));
      return "attributed";
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return "skipped"; // concurrent duplicate
      this.logger.error(`attribution failed for order ${orderId}: ${(e as Error).message}`);
      return "error";
    }
  }

  // ── report ──

  async report(q: AttributionQueryDto) {
    const where: Prisma.ConversionAttributionWhereInput = {
      ...(q.platform ? { platform: q.platform } : {}), ...(q.campaignId ? { campaignId: q.campaignId } : {}),
      ...(q.dateFrom || q.dateTo ? { convertedAt: { ...(q.dateFrom ? { gte: q.dateFrom } : {}), ...(q.dateTo ? { lte: q.dateTo } : {}) } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.conversionAttribution.findMany({ where, ...skipTake(q), orderBy: { convertedAt: "desc" }, include: { order: { select: { id: true, orderNumber: true } }, campaign: { select: { id: true, name: true } }, creative: { select: { id: true, name: true } } } }),
      this.prisma.conversionAttribution.count({ where }),
    ]);
    const customerIds = [...new Set(rows.flatMap((r) => (r.customerId ? [r.customerId] : [])))];
    const customers = customerIds.length ? await this.prisma.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, firstName: true, lastName: true, email: true } }) : [];
    return paginated(rows.map((r) => ({ ...r, customer: customers.find((c) => c.id === r.customerId) ?? null })), total, q);
  }
}
