import { adCookiesHeader } from "@/lib/ad-cookies";
import { anonymousIdForHeader } from "@/lib/anon-id";
import { getAccessToken, hasSessionHint, setAccessToken } from "@/lib/auth-token";
import type { AuthSession } from "@/types/api";

const PUBLIC_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");
const isBrowser = () => typeof window !== "undefined";
// On the server prefer an internal URL (e.g. Docker network) when provided.
const baseUrl = () => (isBrowser() ? PUBLIC_BASE : (process.env.API_INTERNAL_URL || PUBLIC_BASE).replace(/\/$/, ""));

export const GUEST_TOKEN_KEY = "np_guest_token";

export interface ApiError {
  status: number; // 0 = network failure
  message: string;
  code?: string;
  details?: unknown;
}
export type ApiResult<T> = { data: T; error: null } | { data: null; error: ApiError };

export interface ApiFetchOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  /** Next.js ISR revalidation (seconds) for server-side GETs. */
  revalidate?: number | false;
  cache?: RequestCache;
  /** Attach the in-memory access token (default true). */
  auth?: boolean;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export const ok = <T>(data: T): ApiResult<T> => ({ data, error: null });
export const fail = (status: number, message: string, extra: Partial<ApiError> = {}): ApiResult<never> => ({ data: null, error: { status, message, ...extra } });

export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : "";
}

// ── silent refresh (single-flight) ─────────────────────────────────────────

let refreshing: Promise<AuthSession | null> | null = null;

/** Exchanges the httpOnly refresh cookie for a new access token via our own route handler. Never throws. */
export function refreshSession(): Promise<AuthSession | null> {
  if (!isBrowser()) return Promise.resolve(null);
  refreshing ??= (async () => {
    try {
      const res = await fetch("/api/auth/refresh", { method: "POST", credentials: "same-origin", cache: "no-store" });
      if (!res.ok) return null;
      const session = (await res.json()) as AuthSession;
      setAccessToken(session.accessToken);
      return session;
    } catch {
      return null;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

export async function clearSession(): Promise<void> {
  setAccessToken(null);
  if (!isBrowser()) return;
  try {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin", cache: "no-store" });
  } catch {
    /* cookie clearing is best-effort */
  }
}

function redirectToLogin() {
  if (!isBrowser()) return;
  const here = window.location.pathname + window.location.search;
  if (window.location.pathname.startsWith("/account/login")) return;
  window.location.assign(`/account/login?next=${encodeURIComponent(here)}`);
}

function parseError(status: number, body: unknown): ApiError {
  const err = (body as { error?: { message?: string | string[]; code?: string; details?: unknown } } | null)?.error;
  const message = Array.isArray(err?.message) ? err?.message.join(", ") : err?.message;
  return { status, message: message ?? (status >= 500 ? "Something went wrong. Please try again." : "Request failed"), code: err?.code, details: err?.details };
}

/**
 * Base fetch wrapper (server + client safe).
 * - JSON in/out, Content-Type: application/json
 * - Returns { data, error } and NEVER throws
 * - Browser 401 → one silent refresh + retry; if that fails, clear the session cookie and go to /account/login
 */
export async function apiFetch<T>(path: string, opts: ApiFetchOptions = {}, retried = false): Promise<ApiResult<T>> {
  try {
    const headers: Record<string, string> = { Accept: "application/json", ...opts.headers };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (isBrowser()) {
      const token = opts.auth === false ? null : getAccessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      const guest = window.localStorage.getItem(GUEST_TOKEN_KEY);
      if (guest) headers["X-Guest-Token"] = guest;
      const anon = anonymousIdForHeader();
      const ad = adCookiesHeader(); // { fbp?, fbc?, ttclid? } — only with ad consent; lets the server send higher-match-rate conversion events
      if (ad) headers["X-Ad-Cookies"] = ad;
      if (anon) headers["X-Anonymous-ID"] = anon; // lets the API link this browser's history to the account after login / register / checkout
    }

    const init: RequestInit & { next?: { revalidate?: number | false } } = {
      method: opts.method ?? "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    };
    if (opts.cache) init.cache = opts.cache;
    else if (opts.revalidate !== undefined) init.next = { revalidate: opts.revalidate };

    const res = await fetch(`${baseUrl()}${path}`, init);
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON body */
    }

    if (res.status === 401 && isBrowser() && opts.auth !== false) {
      if (!retried && hasSessionHint() && (await refreshSession())) return apiFetch<T>(path, opts, true);
      await clearSession();
      redirectToLogin();
      return fail(401, "Please sign in to continue", { code: "UNAUTHENTICATED" });
    }
    if (!res.ok) return { data: null, error: parseError(res.status, json) };
    return ok(json as T);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return fail(0, "Request cancelled", { code: "ABORTED" });
    if (!isBrowser()) console.warn(`[api] ${path} failed:`, (e as Error).message, (e as { cause?: unknown }).cause ?? "");
    return fail(0, "Network error. Please check your connection and try again.", { code: "NETWORK" });
  }
}
