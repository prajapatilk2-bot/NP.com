import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE } from "@/lib/auth-token";
import { callApi, clearSessionCookies } from "@/lib/server/auth-cookies";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;
  // Best-effort server-side invalidation; the cookies are cleared regardless of the outcome.
  if (refreshToken) await callApi(req, "/auth/logout", { refreshToken });
  const res = NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  clearSessionCookies(res);
  return res;
}
