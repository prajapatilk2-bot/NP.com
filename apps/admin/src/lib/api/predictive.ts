import { apiFetch } from "./client";

export interface PredictiveStats {
  lastComputedAt: string | null;
  totalCustomersScored: number;
  churnDistribution: { low: number; medium: number; high: number };
  rfmSegmentBreakdown: Record<string, { count: number; avgLtv: number }>;
  topLtvCustomers: { id: string; firstName: string; lastName: string; email: string; predictedLtv: number; rfmSegment: string | null; churnScore: number | null }[];
  smartSegments: { id: string; name: string; memberCount: number; lastSyncAt: string | null; isAutoManaged: boolean }[];
}
export const RFM_SEGMENT_NAMES = ["Champions", "Loyal", "New", "Needs Attention", "At Risk", "Hibernating"] as const;

export const getPredictiveStats = () => apiFetch<PredictiveStats>("/admin/predictive/stats");
export const recomputePredictive = () => apiFetch<{ queued: boolean }>("/admin/predictive/recompute", { method: "POST" });
