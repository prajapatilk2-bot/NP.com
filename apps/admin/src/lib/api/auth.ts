import { clearToken, setRefreshToken, setToken } from "@/lib/token";
import type { AdminUser } from "@/types/api";
import { apiFetch } from "./client";

export async function adminLogin(email: string, password: string) {
  const r = await apiFetch<{ accessToken: string; refreshToken: string; user: AdminUser }>("/admin/auth/login", { method: "POST", body: { email, password }, auth: false });
  if (r.data) { setToken(r.data.accessToken); setRefreshToken(r.data.refreshToken); }
  return r;
}
export function adminLogout() { clearToken(); }
export const getAdminMe = () => apiFetch<AdminUser>("/admin/auth/me");
