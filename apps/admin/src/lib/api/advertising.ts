import { apiFetch, qs, type Paginated } from "./client";

export type CreativeType = "IMAGE" | "VIDEO" | "CAROUSEL";
export type CreativeStatus = "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED";
export type CampaignObjective = "AWARENESS" | "TRAFFIC" | "CONVERSIONS" | "RETARGETING" | "ABANDONED_CART" | "PRODUCT_INTEREST" | "REPEAT_PURCHASE" | "WIN_BACK";
export type CampaignStatus = "DRAFT" | "SCHEDULED" | "ACTIVE" | "PAUSED" | "COMPLETED" | "CANCELLED";
export type AdPlatform = "META" | "GOOGLE" | "TIKTOK" | "PINTEREST" | "WHATSAPP" | "EMAIL" | "SMS" | "INTERNAL";
export type AttributionModel = "LAST_CLICK" | "FIRST_CLICK" | "LINEAR" | "VIEW_THROUGH";

export const CREATIVE_TYPES: CreativeType[] = ["IMAGE", "VIDEO", "CAROUSEL"];
export const CREATIVE_STATUSES: CreativeStatus[] = ["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"];
export const OBJECTIVES: CampaignObjective[] = ["AWARENESS", "TRAFFIC", "CONVERSIONS", "RETARGETING", "ABANDONED_CART", "PRODUCT_INTEREST", "REPEAT_PURCHASE", "WIN_BACK"];
export const CAMPAIGN_STATUSES: CampaignStatus[] = ["DRAFT", "SCHEDULED", "ACTIVE", "PAUSED", "COMPLETED", "CANCELLED"];
export const PLATFORMS: AdPlatform[] = ["META", "GOOGLE", "TIKTOK", "PINTEREST", "WHATSAPP", "EMAIL", "SMS", "INTERNAL"];
export const ATTRIBUTION_MODELS: AttributionModel[] = ["LAST_CLICK", "VIEW_THROUGH"]; // FIRST_CLICK / LINEAR are accepted by the API but not computed yet (TODO)
export const CTA_OPTIONS = ["Shop Now", "Learn More", "Buy Now", "Order Now", "Get Offer", "Sign Up"];

/** Server-computed performance. When hasData is false (< 100 impressions) the UI must not present rates as insight. */
export interface Performance { hasData: boolean; impressions: number; clicks: number; conversions: number; revenue: number; spend: number; ctr: number; conversionRate: number; roas: number | null; attributedOrders?: number }

export interface Creative {
  id: string; name: string; type: CreativeType; status: CreativeStatus; headline: string | null; body: string | null; cta: string | null;
  imageUrl: string | null; videoUrl: string | null; thumbnailUrl: string | null; productId: string | null; categoryId: string | null; offerId: string | null;
  targetAudienceDescription: string | null; landingPageUrl: string | null; platforms: AdPlatform[]; isActive: boolean; priority: number;
  startsAt: string | null; endsAt: string | null; impressions: number; clicks: number; conversions: number;
  product?: { id: string; name: string } | null; performance: Performance; createdAt: string;
}
export interface CreativeInput {
  name: string; type: CreativeType; status?: CreativeStatus; headline?: string | null; body?: string | null; cta?: string | null;
  imageUrl?: string | null; videoUrl?: string | null; thumbnailUrl?: string | null; productId?: string | null; categoryId?: string | null; offerId?: string | null;
  landingPageUrl?: string | null; targetAudienceDescription?: string | null; platforms?: AdPlatform[]; isActive?: boolean; priority?: number; startsAt?: string | null; endsAt?: string | null;
}

export interface Campaign {
  id: string; name: string; objective: CampaignObjective; status: CampaignStatus; segmentId: string | null; segment?: { id: string; name: string } | null;
  dailyBudget: string | null; totalBudget: string | null; platforms: AdPlatform[]; startsAt: string | null; endsAt: string | null;
  maxImpressionsPerUser: number; frequencyWindowDays: number; attributionModel: AttributionModel; attributionWindowDays: number;
  impressions: number; clicks: number; conversions: number; revenue: string; spend: string; performance: Performance; createdAt: string;
  _count?: { creatives: number };
}
export interface CampaignCreative extends Creative { sortOrder: number }
export interface CampaignDetail extends Omit<Campaign, "_count"> { creatives: CampaignCreative[] }
export interface CampaignInput {
  name: string; objective: CampaignObjective; segmentId?: string | null; dailyBudget?: number | null; totalBudget?: number | null; platforms?: AdPlatform[];
  startsAt?: string | null; endsAt?: string | null; maxImpressionsPerUser?: number; frequencyWindowDays?: number; attributionModel?: AttributionModel; attributionWindowDays?: number; creativeIds?: string[];
}
export type AudiencePreview = { hasAudience: false; message: string } | { hasAudience: true; sampled: number; matched: number; totalCustomers: number; estimated: number; exact: boolean };
export interface Exclusion { id: string; customerId: string | null; anonymousId: string | null; reason: string | null; expiresAt: string | null; createdAt: string; customer: { id: string; firstName: string; lastName: string; email: string } | null }
export interface SyncLog { id: string; segmentId: string; platform: AdPlatform; status: string; memberCount: number; errorMessage: string | null; startedAt: string; completedAt: string | null }
export interface Attribution {
  id: string; orderId: string; campaignId: string | null; creativeId: string | null; customerId: string | null; platform: AdPlatform | null; attributionModel: AttributionModel;
  orderRevenue: string; convertedAt: string; clickedAt: string | null; impressedAt: string | null;
  order: { id: string; orderNumber: string }; campaign: { id: string; name: string } | null; creative: { id: string; name: string } | null;
  customer: { id: string; firstName: string; lastName: string; email: string } | null;
}

const B = "/admin/advertising";
export const listCreatives = (q: { page?: number; limit?: number; search?: string; status?: string; type?: string; platform?: string; productId?: string } = {}) => apiFetch<Paginated<Creative>>(`${B}/creatives${qs({ ...q })}`);
export const getCreative = (id: string) => apiFetch<Creative>(`${B}/creatives/${id}`);
export const createCreative = (b: CreativeInput) => apiFetch<Creative>(`${B}/creatives`, { method: "POST", body: b });
export const updateCreative = (id: string, b: Partial<CreativeInput>) => apiFetch<Creative>(`${B}/creatives/${id}`, { method: "PATCH", body: b });
export const archiveCreative = (id: string) => apiFetch<unknown>(`${B}/creatives/${id}`, { method: "DELETE" });
export const getCreativePerformance = (id: string) => apiFetch<Performance>(`${B}/creatives/${id}/performance`);

export const listCampaigns = (q: { page?: number; limit?: number; search?: string; status?: string; objective?: string; platform?: string; segmentId?: string } = {}) => apiFetch<Paginated<Campaign>>(`${B}/campaigns${qs({ ...q })}`);
export const getCampaign = (id: string) => apiFetch<CampaignDetail>(`${B}/campaigns/${id}`);
export const createCampaign = (b: CampaignInput) => apiFetch<CampaignDetail>(`${B}/campaigns`, { method: "POST", body: b });
export const updateCampaign = (id: string, b: Partial<CampaignInput>) => apiFetch<CampaignDetail>(`${B}/campaigns/${id}`, { method: "PATCH", body: b });
export const activateCampaign = (id: string) => apiFetch<CampaignDetail>(`${B}/campaigns/${id}/activate`, { method: "POST" });
export const pauseCampaign = (id: string) => apiFetch<CampaignDetail>(`${B}/campaigns/${id}/pause`, { method: "POST" });
export const getCampaignPerformance = (id: string) => apiFetch<Performance>(`${B}/campaigns/${id}/performance`);
export const getAudiencePreview = (id: string) => apiFetch<AudiencePreview>(`${B}/campaigns/${id}/audience-preview`);
export const listExclusions = (id: string) => apiFetch<Exclusion[]>(`${B}/campaigns/${id}/exclusions`);
export const excludeCustomer = (id: string, b: { customerId?: string; anonymousId?: string; reason: string }) => apiFetch<Exclusion>(`${B}/campaigns/${id}/exclude-customer`, { method: "POST", body: b });

export const listAttribution = (q: { page?: number; limit?: number; platform?: string; campaignId?: string; dateFrom?: string; dateTo?: string } = {}) => apiFetch<Paginated<Attribution>>(`${B}/attribution${qs({ ...q })}`);
export const syncSegment = (segmentId: string, platform: AdPlatform) => apiFetch<{ syncLogId: string; status: "success" | "failed" | "skipped"; memberCount: number; skippedNoConsent: number; message?: string }>(`${B}/segments/${segmentId}/sync/${platform}`, { method: "POST" });
export const listSyncLogs = (segmentId: string, q: { page?: number; limit?: number } = {}) => apiFetch<Paginated<SyncLog>>(`${B}/segments/${segmentId}/sync-logs${qs({ ...q })}`);
