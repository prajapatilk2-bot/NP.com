import type { Paginated } from "@/types/api";
import { apiFetch, qs } from "./client";

/* ---------- Blog ---------- */
export interface FaqItem { question: string; answer: string }
export interface BlogListItem {
  id: string; title: string; slug: string; excerpt: string | null; coverImage: string | null; publishedAt: string | null; authorName: string | null;
  authorAvatarUrl: string | null; tags: string[]; readTimeMinutes: number | null; viewCount: number;
}
export interface BlogPostFull extends BlogListItem {
  content: unknown; contentHtml: string | null; metaTitle: string | null; metaDescription: string | null; faqItems: unknown; updatedAt: string;
}
export const getBlogPosts = (q: { page?: number; limit?: number; tag?: string; search?: string } = {}) => apiFetch<Paginated<BlogListItem>>(`/blog${qs({ ...q })}`, { revalidate: 120 });
export const getBlogPost = (slug: string) => apiFetch<BlogPostFull>(`/blog/${encodeURIComponent(slug)}`, { revalidate: 120 });

/* ---------- Reviews ---------- */
export interface Review {
  id: string; rating: number; title: string | null; body: string | null; images: string[]; isVerified: boolean; helpfulCount: number; adminReply: string | null;
  publishedAt: string | null; createdAt: string; reviewerName: string;
}
export interface ReviewsResponse {
  reviews: Review[]; page: number; limit: number; totalPages: number;
  aggregate: { averageRating: number; totalCount: number; distribution: Record<"1" | "2" | "3" | "4" | "5", number> };
}
export type ReviewSort = "recent" | "helpful" | "rating_high" | "rating_low";
export const getReviews = (productId: string, q: { page?: number; limit?: number; sort?: ReviewSort } = {}) => apiFetch<ReviewsResponse>(`/products/${encodeURIComponent(productId)}/reviews${qs({ ...q })}`, { cache: "no-store" });
export const submitReview = (productId: string, body: { rating: number; title?: string; body?: string }) =>
  apiFetch<{ id: string; status: string; isVerified: boolean; message: string }>(`/products/${encodeURIComponent(productId)}/reviews`, { method: "POST", body, cache: "no-store" });
export const markHelpful = (reviewId: string) => apiFetch<{ helpfulCount: number }>(`/reviews/${encodeURIComponent(reviewId)}/helpful`, { method: "POST", cache: "no-store" });

/* ---------- Sleeping ads ---------- */
export interface ServedAd {
  id: string; adType: "BANNER" | "POPUP" | "SIDEBAR"; imageUrl: string | null; headline: string; subtext: string | null; ctaText: string; ctaUrl: string;
  backgroundColor: string | null; badgeText: string | null; showAfterSeconds: number; exitIntentOnly: boolean; maxPerSession?: number;
}
export const getServingAds = (q: { placement: string; categoryIds?: string; exclude?: string; limit?: number }) => apiFetch<ServedAd[]>(`/ads/serving${qs({ ...q })}`, { cache: "no-store" });
export const trackAd = (kind: "impression" | "click", adId: string, placement: string) => apiFetch<{ ok: boolean }>(`/ads/${kind}`, { method: "POST", body: { adId, placement }, cache: "no-store" });
