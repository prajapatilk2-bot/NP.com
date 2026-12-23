import { setAccessToken } from "@/lib/auth-token";
import type { AuthSession, PendingRegistration } from "@/types/api";
import { clearSession, fail, ok, refreshSession, type ApiResult } from "./client";

// Auth goes through our own same-origin route handlers (/api/auth/*) so the refresh token is set as an
// httpOnly cookie by the server. These never trigger the global 401 redirect (bad credentials are normal).
async function bff<T>(path: string, body?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`/api/auth/${path}`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json().catch(() => null)) as (T & { error?: { message?: string | string[]; code?: string } }) | null;
    if (!res.ok) {
      const m = json?.error?.message;
      return fail(res.status, Array.isArray(m) ? m.join(", ") : m ?? "Request failed", { code: json?.error?.code });
    }
    return ok(json as T);
  } catch {
    return fail(0, "Network error. Please check your connection and try again.", { code: "NETWORK" });
  }
}

export interface RegisterInput {
  name: string;
  email: string;
  phone: string;
  password: string;
  marketingConsent: boolean;
  whatsappConsent?: boolean;
  customFields?: Record<string, unknown>;
  referralCode?: string;
}

export async function login(email: string, password: string) {
  const r = await bff<AuthSession>("login", { email, password });
  if (r.data) setAccessToken(r.data.accessToken);
  return r;
}

export async function register(input: RegisterInput) {
  const r = await bff<AuthSession | PendingRegistration>("register", input);
  if (r.data && "accessToken" in r.data) setAccessToken(r.data.accessToken);
  return r;
}

export const logout = () => clearSession();
export const refreshToken = async (): Promise<ApiResult<AuthSession>> => {
  const s = await refreshSession();
  return s ? ok(s) : fail(401, "No active session");
};
export { getProfile as getMe } from "./customers";

// Password reset goes straight to the API (public endpoints, no cookie involved).
export { forgotPassword, resetPassword } from "./password";
