import type { AnalyticsSummary, VisitorEvent } from "@/types/api";
import { apiFetch, qs, type Paginated } from "./client";

export const getAnalyticsSummary = () => apiFetch<AnalyticsSummary>("/admin/analytics/summary");
export const getAnalyticsEvents = (q: { page?: number; limit?: number; eventType?: string; sessionId?: string; customerId?: string } = {}) => apiFetch<Paginated<VisitorEvent>>(`/admin/analytics/events${qs({ ...q })}`);

// ── live visitors ──
export interface LiveSession {
  sessionId: string; anonymousId: string; customerId: string | null; currentPage: string | null; deviceType: string | null;
  startedAt: string; lastSeenAt: string; pageCount: number; isConverted: boolean; utmSource: string | null; utmMedium: string | null; referrer: string | null;
  customer: { id: string; firstName: string; lastName: string } | null;
}
export const getLiveCount = () => apiFetch<{ count: number }>("/admin/analytics/live/count");
export interface LiveData { count: number; sessions: LiveSession[] }
export const getLive = () => apiFetch<LiveData>("/admin/analytics/live");
export const getLiveVisitors = () => apiFetch<LiveData>("/admin/analytics/live");

export interface SessionRow {
  sessionId: string; anonymousId: string; customerId: string | null; startedAt: string; lastSeenAt: string; pageCount: number; eventCount: number;
  deviceType: string | null; browser: string | null; utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; referrer: string | null; isConverted: boolean; currentPage: string | null;
}
export const getSessions = (q: { page?: number; limit?: number; customerId?: string; isConverted?: boolean; deviceType?: string; hasCustomer?: boolean; dateFrom?: string; dateTo?: string } = {}) => apiFetch<Paginated<SessionRow>>(`/admin/analytics/sessions${qs({ ...q })}`);

// ── reports ──
export type Period = "7d" | "30d" | "90d" | "365d";
export interface Overview { period: string; revenue: string; orders: number; newCustomers: number; sessions: number; averageOrderValue: string; conversionRate: string }
export interface RevenuePoint { date: string; revenue: string; orderCount: number; averageOrderValue: string }
export interface Funnel { pageViews: number; productViews: number; addToCart: number; checkoutStarted: number; purchases: number; pageViewToProductView: string; productViewToCart: string; cartToCheckout: string; checkoutToPurchase: string; overallConversion: string }
export interface TopProduct { productId: string; name: string; count?: number; revenue?: string }
export interface TrafficSource { source: string; sessions: number; conversions: number; revenue: string }
export interface CohortRow { cohortWeek: string; customersAcquired: number; [week: `week${number}`]: number | null | string }

export const getOverview = (period: Period) => apiFetch<Overview>(`/admin/analytics/overview${qs({ period })}`);
export const getRevenue = (period: Period, groupBy: "day" | "week" | "month") => apiFetch<RevenuePoint[]>(`/admin/analytics/revenue${qs({ period, groupBy })}`);
export const getFunnel = () => apiFetch<Funnel>("/admin/analytics/funnel");
export const getTopProducts = (q: { period: "7d" | "30d"; metric: "views" | "purchases" | "revenue"; limit?: number }) => apiFetch<TopProduct[]>(`/admin/analytics/top-products${qs({ ...q })}`);
export const getTrafficSources = (period: "7d" | "30d") => apiFetch<TrafficSource[]>(`/admin/analytics/traffic-sources${qs({ period })}`);
export const getCohorts = () => apiFetch<CohortRow[]>("/admin/analytics/cohorts");

// ── customer 360 ──
export interface Customer360 {
  profile: { id: string; firstName: string; lastName: string; email: string; phone: string | null; createdAt: string; marketingConsent: boolean; whatsappConsent: boolean; isEmailVerified: boolean; isPhoneVerified: boolean };
  stats: { lifetimeValue: string; totalOrders: number; averageOrderValue: string; totalProductsOrdered: number; firstOrderDate: string | null; lastOrderDate: string | null; daysSinceLastOrder: number | null; averageDaysBetweenOrders: number | null };
  recentOrders: { orderNumber: string; createdAt: string; total: string; status: string; itemCount: number }[];
  topProducts: { productId: string; name: string; timesOrdered: number; lastOrderDate: string }[];
  browsing: { totalPageViews: number; totalProductViews: number; totalSearches: number; mostViewedProducts: { productId: string; name: string | null; viewCount: number }[]; lastActive: string | null };
  sessions: { totalSessions: number; averagePageDepth: number; conversionRate: number; deviceBreakdown: { mobile: number; tablet: number; desktop: number } };
  wishlist: string[];
  segments: { id: string; name: string; joinedAt: string }[];
  identityLinks: { anonymousId: string; linkedAt: string; linkMethod: string }[];
}
export type JourneyItem =
  | { kind: "event"; id: string; type: string; at: string; productId: string | null; productName: string | null; pageUrl: string; query: string | null }
  | { kind: "order"; id: string; type: "ORDER_PLACED"; at: string; orderNumber: string; total: string; status: string };
export const getCustomer360 = (id: string) => apiFetch<Customer360>(`/admin/customers/${id}/360`);
export const getJourney = (id: string, before?: string) => apiFetch<{ items: JourneyItem[]; nextBefore: string | null }>(`/admin/customers/${id}/journey${qs({ limit: 50, before })}`);
