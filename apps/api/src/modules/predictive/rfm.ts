import type { RfmSegment } from "./predictive.constants";

/** Pure scoring functions (kept free of I/O so they are trivially testable). */
export const NO_ORDER_RECENCY_DAYS = 9999;
export const LTV_HORIZON_YEARS = 3;
export const LTV_CAP_INR = 500_000;

export const rScore = (days: number) => (days <= 7 ? 5 : days <= 30 ? 4 : days <= 90 ? 3 : days <= 180 ? 2 : 1);
export const fScore = (orders: number) => (orders >= 10 ? 5 : orders >= 5 ? 4 : orders >= 3 ? 3 : orders >= 2 ? 2 : orders >= 1 ? 1 : 0);
export const mScore = (spend: number) => (spend >= 50_000 ? 5 : spend >= 20_000 ? 4 : spend >= 10_000 ? 3 : spend >= 3_000 ? 2 : spend >= 500 ? 1 : 0);

export function rfmSegment(r: number, f: number): RfmSegment {
  if (r >= 4 && f >= 4) return "Champions";
  if (r >= 3 && f >= 3) return "Loyal";
  if (r >= 4 && f <= 2) return "New";
  if (r === 3 && f <= 2) return "Needs Attention";
  if (r <= 2 && f >= 3) return "At Risk";
  return "Hibernating"; // r <= 2 && f <= 2
}

export function churnScore(r: number, f: number, orders: number): number {
  if (orders === 0) return 80;
  return Math.max(0, Math.min(100, (5 - r) * 15 + (5 - f) * 10));
}

export function predictedLtv(orders: number, spend: number, daysSinceFirstOrder: number): number {
  if (orders < 1) return 0;
  const aov = spend / orders;
  const perYear = orders / Math.max(1, daysSinceFirstOrder / 365);
  return Math.round(Math.min(LTV_CAP_INR, aov * perYear * LTV_HORIZON_YEARS) * 100) / 100;
}

export interface CustomerAgg { orders: number; spend: number; firstOrderAt: Date | null; lastOrderAt: Date | null }

export function scoreCustomer(agg: CustomerAgg, now = new Date()) {
  const DAY = 86_400_000;
  const recency = agg.lastOrderAt ? Math.max(0, Math.floor((now.getTime() - agg.lastOrderAt.getTime()) / DAY)) : NO_ORDER_RECENCY_DAYS;
  const sinceFirst = agg.firstOrderAt ? Math.max(0, Math.floor((now.getTime() - agg.firstOrderAt.getTime()) / DAY)) : 0;
  const r = rScore(recency); const f = fScore(agg.orders);
  return {
    rfmRecency: recency, rfmFrequency: agg.orders, rfmMonetary: Math.round(agg.spend * 100) / 100,
    rfmSegment: rfmSegment(r, f), churnScore: churnScore(r, f, agg.orders), predictedLtv: predictedLtv(agg.orders, agg.spend, sinceFirst),
  };
}
