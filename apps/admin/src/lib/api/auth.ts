import { clearToken, setRefreshToken, setToken } from "@/lib/token";
import type { AdminUser } from "@/types/api";
import { apiFetch } from "./client";

export interface AdminSession { accessToken: string; refreshToken: string; user: AdminUser & { firstLogin?: boolean } }
export type LoginResponse = AdminSession | { requiresTotp: true; tempToken: string };

function store(s: AdminSession) { setToken(s.accessToken); setRefreshToken(s.refreshToken); }

export async function adminLogin(email: string, password: string) {
  const r = await apiFetch<LoginResponse>("/admin/auth/login", { method: "POST", body: { email, password }, auth: false });
  if (r.data && "accessToken" in r.data) store(r.data);
  return r;
}
/** Step 2 of a 2FA login: the 5-minute temp token goes in the Authorization header. */
export async function adminTotpVerify(tempToken: string, code: string) {
  const r = await apiFetch<AdminSession>("/admin/auth/totp/verify", { method: "POST", body: { code }, auth: false, headers: { Authorization: `Bearer ${tempToken}` } });
  if (r.data) store(r.data);
  return r;
}
export const totpSetup = () => apiFetch<{ secret: string; qrCodeDataUrl: string }>("/admin/auth/totp/setup");
export async function totpConfirm(code: string) {
  const r = await apiFetch<AdminSession & { enabled: boolean }>("/admin/auth/totp/confirm", { method: "POST", body: { code } });
  if (r.data) store(r.data); // fresh 2FA-verified session so sensitive actions work immediately
  return r;
}
export const totpDisable = (code: string) => apiFetch<{ enabled: boolean }>("/admin/auth/totp/disable", { method: "POST", body: { code } });
export function adminLogout() { clearToken(); }
export const getAdminMe = () => apiFetch<AdminUser>("/admin/auth/me");
