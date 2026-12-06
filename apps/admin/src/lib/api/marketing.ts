import { apiFetch, qs, type Paginated } from "./client";

/* ---------- Reviews ---------- */
export type ReviewStatus = "PENDING" | "APPROVED" | "REJECTED";
export interface AdminReview {
  id: string; productId: string; rating: number; title: string | null; body: string | null; images: string[]; status: ReviewStatus; isVerified: boolean;
  helpfulCount: number; adminReply: string | null; publishedAt: string | null; createdAt: string;
  customer: { firstName: string; lastName: string; email: string } | null; product: { name: string; slug: string };
}
export type ReviewPage = Paginated<AdminReview> & { pendingCount: number };
export const listReviews = (q: { page?: number; limit?: number; status?: string; productId?: string; rating?: number | string; dateFrom?: string; dateTo?: string }) => apiFetch<ReviewPage>(`/admin/reviews${qs({ ...q })}`);
export const approveReview = (id: string) => apiFetch<AdminReview>(`/admin/reviews/${id}/approve`, { method: "PATCH" });
export const rejectReview = (id: string) => apiFetch<AdminReview>(`/admin/reviews/${id}/reject`, { method: "PATCH" });
export const replyReview = (id: string, adminReply: string) => apiFetch<AdminReview>(`/admin/reviews/${id}/reply`, { method: "PATCH", body: { adminReply } });
export const deleteReview = (id: string) => apiFetch<{ deleted: boolean }>(`/admin/reviews/${id}`, { method: "DELETE" });

/* ---------- Blog ---------- */
export type BlogStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export interface FaqItem { question: string; answer: string }
export interface BlogRow { id: string; title: string; slug: string; excerpt: string | null; status: BlogStatus; publishedAt: string | null; viewCount: number; tags: string[]; readTimeMinutes: number | null; source: string | null; updatedAt: string }
export interface BlogPost extends BlogRow {
  content: Record<string, unknown>; contentHtml: string | null; coverImage: string | null; authorName: string | null; authorAvatarUrl: string | null;
  metaTitle: string | null; metaDescription: string | null; faqItems: FaqItem[] | null;
}
export type BlogInput = Partial<Pick<BlogPost, "title" | "slug" | "excerpt" | "content" | "contentHtml" | "coverImage" | "status" | "authorName" | "authorAvatarUrl" | "metaTitle" | "metaDescription" | "tags">> & { faqItems?: FaqItem[]; publishedAt?: string | null };
export const listBlog = (q: { page?: number; limit?: number; status?: string; search?: string }) => apiFetch<Paginated<BlogRow>>(`/admin/blog${qs({ ...q })}`);
export const getBlog = (id: string) => apiFetch<BlogPost>(`/admin/blog/${id}`);
export const createBlog = (b: BlogInput) => apiFetch<BlogPost>("/admin/blog", { method: "POST", body: b });
export const updateBlog = (id: string, b: BlogInput) => apiFetch<BlogPost>(`/admin/blog/${id}`, { method: "PATCH", body: b });
export const archiveBlog = (id: string) => apiFetch<BlogPost>(`/admin/blog/${id}`, { method: "DELETE" });
export const importBlog = (b: { source: "markdown" | "wordpress" | "notion"; content?: string; url?: string; notionApiKey?: string; notionPageId?: string }) => apiFetch<BlogPost>("/admin/blog/import", { method: "POST", body: b });
export const previewNotion = (notionPageId: string, notionApiKey: string) => apiFetch<{ title: string; excerpt: string }>(`/admin/blog/import/preview${qs({ source: "notion", notionPageId, notionApiKey })}`);

/* ---------- Sleeping ads ---------- */
export type AdStatus = "SLEEPING" | "ACTIVE" | "PAUSED" | "ARCHIVED";
export type AdType = "BANNER" | "POPUP" | "SIDEBAR";
export const PLACEMENTS = ["homepage", "pdp", "cart", "category", "search", "checkout", "post_purchase"] as const;
export interface SleepingAd {
  id: string; name: string; status: AdStatus; adType: AdType; imageUrl: string | null; headline: string; subtext: string | null; ctaText: string; ctaUrl: string;
  backgroundColor: string | null; badgeText: string | null; placements: string[]; targetCategoryIds: string[]; targetSegmentIds: string[]; targetNewVisitor: boolean;
  targetMinOrders: number | null; targetCartMin: number | null; showAfterSeconds: number; exitIntentOnly: boolean; maxPerSession: number; priority: number; weight: number;
  startDate: string | null; endDate: string | null; impressions: number; clicks: number; createdAt: string;
}
export type AdInput = Partial<Omit<SleepingAd, "id" | "impressions" | "clicks" | "createdAt">>;
export interface AdsPage extends Paginated<SleepingAd> { stats: { total: number; active: number; sleeping: number; impressions: number; clicks: number; avgCtr: number } }
export const listAds = (q: { page?: number; limit?: number; status?: string; adType?: string; placement?: string }) => apiFetch<AdsPage>(`/admin/sleeping-ads${qs({ ...q })}`);
export const getAd = (id: string) => apiFetch<SleepingAd>(`/admin/sleeping-ads/${id}`);
export const createAd = (b: AdInput) => apiFetch<SleepingAd>("/admin/sleeping-ads", { method: "POST", body: b });
export const updateAd = (id: string, b: AdInput) => apiFetch<SleepingAd>(`/admin/sleeping-ads/${id}`, { method: "PATCH", body: b });
export const setAdStatus = (id: string, status: AdStatus) => apiFetch<SleepingAd>(`/admin/sleeping-ads/${id}/status`, { method: "PATCH", body: { status } });
export const deleteAd = (id: string) => apiFetch<{ deleted: boolean }>(`/admin/sleeping-ads/${id}`, { method: "DELETE" });

/* ---------- UTM analytics ---------- */
export interface UtmReport {
  topSources: { source: string; orders: number; revenue: number }[]; topCampaigns: { campaign: string; orders: number; revenue: number }[];
  organicVsPaid: { organic: { orders: number; revenue: number }; paid: { orders: number; revenue: number } }; totalOrders: number;
}
export const getUtmReport = () => apiFetch<UtmReport>("/admin/analytics/utm-sources");
