import type { AnalyticsSummary, VisitorEvent } from "@/types/api";
import { apiFetch, qs, type Paginated } from "./client";

export const getAnalyticsSummary = () => apiFetch<AnalyticsSummary>("/admin/analytics/summary");
export const getAnalyticsEvents = (q: { page?: number; limit?: number; eventType?: string } = {}) => apiFetch<Paginated<VisitorEvent>>(`/admin/analytics/events${qs({ ...q })}`);
