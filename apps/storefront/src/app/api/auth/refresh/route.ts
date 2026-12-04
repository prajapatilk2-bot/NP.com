import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE } from "@/lib/auth-token";
import { apiErrorResponse, callApi, clearSessionCookies, setSessionCookies } from "@/lib/server/auth-cookies";

export const dynamic = "force-dynamic";

interface Refreshed { accessToken: string; refreshToken: string }

export async function POST(req: NextRequest) {
  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;
  if (!refreshToken) return NextResponse.json({ error: { statusCode: 401, message: "No session" } }, { status: 401 });

  const { status, json } = await callApi<Refreshed>(req, "/auth/refresh", { refreshToken });
  if (status !== 200 || !json?.accessToken) {
    const res = apiErrorResponse(status, json);
    if (status === 401) clearSessionCookies(res); // token is invalid/expired: drop the cookies
    return res;
  }

  // The API doesn't return the user on refresh, so fetch the profile with the new access token.
  const api = (process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");
  const me = await fetch(`${api}/customers/me`, { cache: "no-store", headers: { Authorization: `Bearer ${json.accessToken}` } })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);

  const res = NextResponse.json({ accessToken: json.accessToken, user: me }, { headers: { "Cache-Control": "no-store" } });
  setSessionCookies(res, json.refreshToken); // rotating refresh: always store the new one
  return res;
}
