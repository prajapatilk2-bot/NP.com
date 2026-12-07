import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, SESSION_HINT_COOKIE } from "@/lib/auth-token";

const THIRTY_DAYS = 30 * 24 * 60 * 60;
const isProd = process.env.NODE_ENV === "production";
const API = (process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");

export function setSessionCookies(res: NextResponse, refreshToken: string) {
  res.cookies.set(REFRESH_COOKIE, refreshToken, { httpOnly: true, secure: isProd, sameSite: "lax", path: "/", maxAge: THIRTY_DAYS });
  res.cookies.set(SESSION_HINT_COOKIE, "1", { httpOnly: false, secure: isProd, sameSite: "lax", path: "/", maxAge: THIRTY_DAYS });
}

export function clearSessionCookies(res: NextResponse) {
  res.cookies.set(REFRESH_COOKIE, "", { httpOnly: true, secure: isProd, sameSite: "lax", path: "/", maxAge: 0 });
  res.cookies.set(SESSION_HINT_COOKIE, "", { httpOnly: false, secure: isProd, sameSite: "lax", path: "/", maxAge: 0 });
}

/** Client IP as seen by this server, forwarded so the API's per-IP rate limits apply to the real visitor. */
const clientIp = (req: NextRequest) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.ip || "";

export async function callApi<T>(req: NextRequest, path: string, body: unknown): Promise<{ status: number; json: T | null }> {
  try {
    const ip = clientIp(req);
    const anon = req.headers.get("x-anonymous-id")?.slice(0, 64);
    const res = await fetch(`${API}${path}`, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...(ip ? { "X-Forwarded-For": ip } : {}), ...(anon ? { "X-Anonymous-ID": anon } : {}), "User-Agent": req.headers.get("user-agent") ?? "" },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: (await res.json().catch(() => null)) as T | null };
  } catch {
    return { status: 502, json: null };
  }
}

export const apiErrorResponse = (status: number, json: unknown) =>
  NextResponse.json(
    (json as { error?: unknown } | null)?.error ? json : { error: { statusCode: status || 502, message: status === 502 ? "Unable to reach the server. Please try again." : "Request failed" } },
    { status: status || 502, headers: { "Cache-Control": "no-store" } },
  );

interface PendingRegistration { status: string; email: string; phone: string; phoneVerificationRequired: boolean }
interface ApiSession { accessToken: string; refreshToken: string; user: unknown }

/** Shared by login + register: forward to the API, move the refresh token into an httpOnly cookie. */
export async function sessionRoute(req: NextRequest, apiPath: string, body: unknown) {
  const { status, json } = await callApi<ApiSession | PendingRegistration>(req, apiPath, body);
  // Registration while verification is required: no session yet — pass the next step through (and set no cookies).
  if (status >= 200 && status < 300 && json && "status" in json && !("accessToken" in json)) return NextResponse.json(json, { status: 200, headers: { "Cache-Control": "no-store" } });
  if (status < 200 || status >= 300 || !json || !("accessToken" in json)) return apiErrorResponse(status, json);
  const res = NextResponse.json({ accessToken: json.accessToken, user: json.user }, { status: 200, headers: { "Cache-Control": "no-store" } });
  setSessionCookies(res, json.refreshToken);
  return res;
}
