import type { AuditLog, SettingsMap } from "@/types/api";
import { apiFetch, qs, type Paginated } from "./client";

export const getSettings = () => apiFetch<SettingsMap>("/admin/settings");
export const updateSettings = (values: SettingsMap) => apiFetch<SettingsMap>("/admin/settings", { method: "PATCH", body: values });
export const getAuditLogs = (q: { page?: number; limit?: number; adminUserId?: string; entity?: string; dateFrom?: string; dateTo?: string } = {}) => apiFetch<Paginated<AuditLog>>(`/admin/audit-logs${qs({ ...q })}`);
export const getAuditFilters = () => apiFetch<{ admins: { id: string; email: string; firstName: string; lastName: string }[]; entities: string[] }>("/admin/audit-logs/filters");
