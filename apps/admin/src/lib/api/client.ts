import { clearToken, getRefreshToken, getToken, setRefreshToken, setToken } from "@/lib/token";

export const BASE = (process.env.NEXT_PUBLIC_ADMIN_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");

export interface ApiError { status: number; message: string; code?: string; details?: unknown }
export type ApiResult<T> = { data: T; error: null } | { data: null; error: ApiError };

export const ok = <T,>(data: T): ApiResult<T> => ({ data, error: null });
export const fail = (status: number, message: string): ApiResult<never> => ({ data: null, error: { status, message } });

export function qs(params: Record<string, string | number | boolean | Date | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    sp.set(k, v instanceof Date ? v.toISOString() : String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export interface Paginated<T> { data: T[]; total: number; page: number; limit: number; totalPages: number }

let refreshing: Promise<boolean> | null = null;
/** Single-flight: swaps the refresh token for a new pair. Resolves false if there is none or it is rejected. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    const rt = getRefreshToken();
    if (!rt) return false;
    try {
      const res = await fetch(`${BASE}/admin/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: rt }), cache: "no-store" });
      if (!res.ok) return false;
      const j = (await res.json()) as { accessToken: string; refreshToken: string };
      setToken(j.accessToken);
      setRefreshToken(j.refreshToken);
      return true;
    } catch { return false; }
  })().finally(() => { refreshing = null; });
  return refreshing;
}

interface Opts { method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown; auth?: boolean; signal?: AbortSignal; headers?: Record<string, string> }

/** Never throws. A 401 on an authenticated call clears the token and sends the admin to /login. */
export async function apiFetch<T>(path: string, opts: Opts = {}, retried = false): Promise<ApiResult<T>> {
  try {
    const headers: Record<string, string> = { Accept: "application/json", ...(opts.headers ?? {}) };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    const token = getToken();
    if (opts.auth !== false && token && !headers.Authorization) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${BASE}${path}`, { method: opts.method ?? "GET", headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), cache: "no-store", signal: opts.signal });
    const json = (await res.json().catch(() => null)) as unknown;
    if (res.ok) return ok(json as T);
    if (res.status === 401 && opts.auth !== false && !retried && typeof window !== "undefined" && (await refreshSession())) return apiFetch<T>(path, opts, true);
    if (res.status === 401 && opts.auth !== false && typeof window !== "undefined") {
      clearToken();
      if (!location.pathname.startsWith("/login")) location.assign(`/login?next=${encodeURIComponent(location.pathname)}`);
    }
    const err = (json as { error?: { message?: string | string[]; code?: string; details?: unknown } } | null)?.error;
    const message = Array.isArray(err?.message) ? err?.message.join(", ") : err?.message;
    return { data: null, error: { status: res.status, message: message ?? (res.status >= 500 ? "Server error. Please try again." : "Request failed"), code: err?.code, details: err?.details } };
  } catch (e) {
    if ((e as Error).name === "AbortError") return fail(0, "Request cancelled");
    return fail(0, "Network error. Check your connection.");
  }
}

/** For SWR fetchers: unwrap or throw so SWR's `error` is populated. */
export async function unwrap<T>(p: Promise<ApiResult<T>>): Promise<T> {
  const r = await p;
  if (r.error) throw new Error(r.error.message);
  return r.data;
}
