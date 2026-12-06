import { apiFetch, qs, type Paginated } from "./client";

export interface SecurityEvent { id: string; event: string; actor: string | null; actorType: string; ip: string | null; userAgent: string | null; key: string | null; metadata: unknown; severity: "INFO" | "WARN" | "CRITICAL"; createdAt: string }
export interface SecurityDashboard {
  twoFaEnabled: boolean; recent: SecurityEvent[]; critical24h: number;
  lockedAccounts: { email: string; attempts: number; lockedUntil: string | null }[];
  blockedIps: { ip: string; expiresInSeconds: number }[];
}
export const getSecurityDashboard = (severity?: string) => apiFetch<SecurityDashboard>(`/admin/security/dashboard${qs({ severity })}`);
export const getCriticalCount = () => apiFetch<{ count: number }>("/admin/security/critical-count");
export const getSecurityAuditLog = (q: { page?: number; limit?: number; event?: string; severity?: string; actor?: string; dateFrom?: string; dateTo?: string } = {}) => apiFetch<Paginated<SecurityEvent>>(`/admin/security/audit-log${qs({ ...q })}`);
export const unlockAccount = (email: string) => apiFetch<{ unlocked: boolean; wasLocked: boolean }>("/admin/security/unlock-account", { method: "POST", body: { email } });
export const unblockIp = (ip: string) => apiFetch<{ unblocked: boolean }>("/admin/security/unblock-ip", { method: "POST", body: { ip } });
