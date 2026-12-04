import { apiFetch } from "./client";

export type RecoContext = "pdp" | "cart" | "homepage" | "post_purchase";
export interface RecoProduct {
  id: string; name: string; slug: string; price: string | null; comparePrice: string | null; image: { url: string; altText: string | null } | null;
  averageRating: number | null; reviewCount: number; algorithm: string; variantId: string | null;
}
export interface RecoSettings {
  "recommendations.show_on_pdp": boolean; "recommendations.show_on_cart": boolean; "recommendations.show_on_homepage": boolean; "recommendations.show_post_purchase": boolean;
}
export const SETTING_FOR: Record<RecoContext, keyof RecoSettings> = {
  pdp: "recommendations.show_on_pdp", cart: "recommendations.show_on_cart", homepage: "recommendations.show_on_homepage", post_purchase: "recommendations.show_post_purchase",
};

/** Never rejects; any failure is an empty list. */
export async function getRecommendations(path: string, signal?: AbortSignal): Promise<RecoProduct[]> {
  const r = await apiFetch<RecoProduct[]>(path, { cache: "no-store", signal });
  return Array.isArray(r.data) ? r.data : [];
}
export async function getRecoSettings(): Promise<RecoSettings | null> {
  const r = await apiFetch<RecoSettings>("/recommendations/settings", { cache: "no-store" });
  return r.data ?? null;
}
/** Fire-and-forget click tracking: never awaited by callers, never throws. */
export function trackRecoClick(productId: string, algorithm: string, sourceContext: RecoContext): void {
  try { void apiFetch("/recommendations/click", { method: "POST", body: { productId, algorithm, sourceContext } }).catch(() => undefined); } catch { /* ignore */ }
}
