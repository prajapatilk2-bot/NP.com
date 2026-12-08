import { apiFetch, qs, type Paginated } from "./client";

export type RoasPlatform = "META" | "GOOGLE" | "TIKTOK" | "PINTEREST";
export const ROAS_PLATFORMS: RoasPlatform[] = ["META", "GOOGLE", "TIKTOK", "PINTEREST"];
export type GroupBy = "day" | "week" | "month";

export interface Agg { spend: number; revenue: number; grossProfit: number; orders: number; newCustomers: number; roas: number; roi: number; cpa: number; iroas: number | null; acos: number; mer: number; poas: number }
export interface RoasSeries { date: string; spend: number; revenue: number; roas: number; poas: number; cpa: number; mer: number }
export interface RoasReport { from: string; to: string; groupBy: GroupBy; platform: RoasPlatform | null; rows: (Agg & { date: string })[]; summary: Agg; previous: Agg; sparklines: (Agg & { date: string })[]; lastSyncedAt: string | null }
export interface SpendDay { date: string; total: number; META: number; GOOGLE: number; TIKTOK: number; PINTEREST: number }
export interface CampaignRow { platform: RoasPlatform; campaignId: string; name: string; spend: number; impressions: number; clicks: number; revenue: number; orders: number; roas: number; poas: number; cpa: number }
export type CampaignSort = "spend" | "revenue" | "roas" | "poas" | "cpa" | "orders" | "name";
export interface SyncResult { ok: boolean; date: string; locked: boolean; platforms: { platform: RoasPlatform; ok: boolean; status?: string; rows?: number; note?: string; error?: string }[] }

export const ALERT_METRICS = ["roas", "roi", "cpa", "poas", "mer", "acos"] as const;
export type AlertMetric = (typeof ALERT_METRICS)[number];
export interface AlertRule {
  id: string; name: string; metric: AlertMetric; platform: RoasPlatform | null; campaignId: string | null; condition: "BELOW" | "ABOVE"; threshold: string | number;
  windowDays: number; channels: ("email" | "whatsapp")[]; recipients: string[]; isActive: boolean; lastFiredAt: string | null; cooldownHours: number;
}
export type AlertInput = Omit<AlertRule, "id" | "lastFiredAt" | "threshold" | "platform"> & { threshold: number; platform?: RoasPlatform };
export interface DeliveryResult { channel: "email" | "whatsapp"; to: string; ok: boolean; error?: string }

const B = "/admin/analytics/roas";
export const getRoas = (q: { from: string; to: string; platform?: string; groupBy: GroupBy }) => apiFetch<RoasReport>(`${B}${qs({ ...q })}`);
export const getSpendBreakdown = (q: { from: string; to: string }) => apiFetch<SpendDay[]>(`${B}/spend-breakdown${qs({ ...q })}`);
export const getRoasCampaigns = (q: { from: string; to: string; platform?: string; page: number; limit: number; sortBy: CampaignSort; dir: "asc" | "desc" }) => apiFetch<Paginated<CampaignRow>>(`${B}/campaigns${qs({ ...q })}`);
export const syncRoas = (date?: string) => apiFetch<SyncResult>(`${B}/sync`, { method: "POST", body: date ? { date } : {} });
export const listAlertRules = () => apiFetch<AlertRule[]>(`${B}/alerts`);
export const createAlertRule = (b: Partial<AlertInput>) => apiFetch<AlertRule>(`${B}/alerts`, { method: "POST", body: b });
export const updateAlertRule = (id: string, b: Partial<AlertInput>) => apiFetch<AlertRule>(`${B}/alerts/${id}`, { method: "PATCH", body: b });
export const deleteAlertRule = (id: string) => apiFetch<{ deleted: boolean }>(`${B}/alerts/${id}`, { method: "DELETE" });
export const testAlertRule = (id: string) => apiFetch<{ ok: boolean; results: DeliveryResult[] }>(`${B}/alerts/${id}/test`, { method: "POST", body: {} });
