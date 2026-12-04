import { Prisma } from "@nutropact/database";

/** Below this many impressions a creative has no statistically meaningful performance. */
export const MIN_IMPRESSIONS_FOR_DATA = 100;

export const money = (d: Prisma.Decimal | number | string | null | undefined) => new Prisma.Decimal(d ?? 0).toFixed(2);

interface Counters { impressions: number; clicks: number; conversions: number; revenue: Prisma.Decimal | number | string; spend?: Prisma.Decimal | number | string }

/**
 * Honest performance numbers. With zero impressions everything is zero (nothing is estimated). With some impressions the
 * ratios are real arithmetic on real counters, but `hasData` stays false until MIN_IMPRESSIONS_FOR_DATA so the UI can
 * say "insufficient data". ROAS is null (not 0) when there is revenue tracking but no recorded spend.
 */
export function performanceOf(c: Counters) {
  const revenue = new Prisma.Decimal(c.revenue ?? 0);
  const spend = new Prisma.Decimal(c.spend ?? 0);
  const any = c.impressions > 0;
  const round = (n: number) => Math.round(n * 10_000) / 10_000;
  return {
    hasData: c.impressions >= MIN_IMPRESSIONS_FOR_DATA,
    impressions: c.impressions, clicks: c.clicks, conversions: c.conversions,
    revenue: money(revenue), spend: money(spend),
    ctr: any ? round(c.clicks / c.impressions) : 0,
    conversionRate: c.clicks > 0 ? round(c.conversions / c.clicks) : 0,
    roas: !any ? 0 : spend.gt(0) ? round(revenue.div(spend).toNumber()) : null,
  };
}
