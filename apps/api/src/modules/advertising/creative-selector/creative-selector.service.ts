import { Injectable } from "@nestjs/common";
import { AdPlatform, CampaignObjective, CampaignStatus, CreativeStatus, PrismaClient, type AdCreative } from "@nutropact/database";
import { MIN_IMPRESSIONS_FOR_DATA } from "../performance";

export interface SelectionContext { customerId?: string; anonymousId?: string; platform: AdPlatform }
const DAY = 86_400_000;

/**
 * Picks which creative of a campaign to show to one visitor. Read-only: impressions are logged by the tracking
 * pipeline when the ad is actually shown, never by selecting.
 */
@Injectable()
export class CreativeSelectorService {
  constructor(private readonly prisma: PrismaClient) {}

  async selectCreative(campaignId: string, ctx: SelectionContext, rng: () => number = Math.random): Promise<AdCreative | null> {
    const now = new Date();
    const campaign = await this.prisma.adCampaign.findUnique({
      where: { id: campaignId },
      include: { creatives: { orderBy: { sortOrder: "asc" }, include: { creative: true } } },
    });
    // The campaign itself must be live, inside its schedule and running on this platform.
    if (!campaign || campaign.status !== CampaignStatus.ACTIVE) return null;
    if ((campaign.startsAt && campaign.startsAt > now) || (campaign.endsAt && campaign.endsAt < now)) return null;
    if (campaign.platforms.length && !campaign.platforms.includes(ctx.platform)) return null;

    // 1-3. active creatives, platform-compatible, inside their own schedule
    const eligible = campaign.creatives.map((x) => x.creative).filter((c) =>
      c.isActive && c.status === CreativeStatus.ACTIVE
      && (c.platforms.length === 0 || c.platforms.includes(ctx.platform))
      && (!c.startsAt || c.startsAt <= now) && (!c.endsAt || c.endsAt >= now));
    if (!eligible.length) return null;

    // Resolve the customer behind an anonymous ID so a customer-level exclusion also covers their browsers.
    let customerId = ctx.customerId;
    if (!customerId && ctx.anonymousId) customerId = (await this.prisma.identityLink.findFirst({ where: { anonymousId: ctx.anonymousId }, select: { customerId: true } }))?.customerId;
    const who = [...(customerId ? [{ customerId }] : []), ...(ctx.anonymousId ? [{ anonymousId: ctx.anonymousId }] : [])];

    if (who.length) {
      // 4. exclusions (manual, unsubscribed, purchased)
      const excluded = await this.prisma.campaignExclusion.count({ where: { campaignId, OR: who, AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }] } });
      if (excluded > 0) return null;
      // Customers who bought since the campaign started are excluded automatically (except repeat-purchase style campaigns).
      if (customerId && campaign.objective !== CampaignObjective.REPEAT_PURCHASE) {
        const bought = await this.prisma.order.count({ where: { customerId, status: { notIn: ["CANCELLED", "REFUNDED"] }, createdAt: { gte: campaign.startsAt ?? campaign.createdAt } } });
        if (bought > 0) return null;
      }
      // 5. frequency cap from the impression log
      const seen = await this.prisma.campaignImpressionLog.count({ where: { campaignId, OR: who, impressedAt: { gte: new Date(now.getTime() - campaign.frequencyWindowDays * DAY) } } });
      if (seen >= campaign.maxImpressionsPerUser) return null;
    }

    // 6. weighted random. CTR weighting only when EVERY candidate has enough real data; otherwise priority alone.
    // (Mixing measured CTRs with priorities would compare unlike numbers, and we never invent a CTR.)
    const measured = eligible.every((c) => c.impressions > MIN_IMPRESSIONS_FOR_DATA);
    let weights = eligible.map((c) => (measured ? c.clicks / c.impressions : c.priority));
    if (weights.every((w) => w <= 0)) weights = eligible.map((c) => c.priority); // all-zero CTRs: fall back to priority
    const total = weights.reduce((a, b) => a + b, 0);
    let r = rng() * total;
    for (let i = 0; i < eligible.length; i++) {
      r -= weights[i] as number;
      if (r < 0) return eligible[i] as AdCreative;
    }
    return eligible[eligible.length - 1] as AdCreative;
  }
}
