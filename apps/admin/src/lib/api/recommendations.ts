import { apiFetch } from "./client";

export interface RecoStats {
  lastComputedAt: string | null; totalScoreRecords: number; algorithmBreakdown: Record<string, number>;
  algorithms: { algorithm: string; records: number; avgScore: number }[]; clicksLast7Days: number; conversionRate: number;
  topTrending: { id: string; name: string; slug: string; image: string | null; score: number }[];
}
export interface RecoSettings {
  "recommendations.show_on_pdp": boolean; "recommendations.show_on_cart": boolean; "recommendations.show_on_homepage": boolean; "recommendations.show_post_purchase": boolean; "recommendations.min_score_threshold": number;
}
export const getRecoStats = () => apiFetch<RecoStats>("/admin/recommendations/stats");
export const recomputeReco = () => apiFetch<{ queued: boolean }>("/admin/recommendations/recompute", { method: "POST" });
export const getRecoSettings = () => apiFetch<RecoSettings>("/admin/recommendations/settings");
export const updateRecoSettings = (b: Partial<RecoSettings>) => apiFetch<RecoSettings>("/admin/recommendations/settings", { method: "PATCH", body: b });
