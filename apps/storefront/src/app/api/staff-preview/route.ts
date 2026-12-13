import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function errorPage(message: string): NextResponse {
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Preview Error</title></head>
<body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f4f4f5">
  <div style="max-width:360px;text-align:center;padding:2rem">
    <p style="font-size:2.5rem;margin:0">🔒</p>
    <h1 style="margin:.75rem 0 .5rem;font-size:1.25rem;color:#18181b">Staff Preview Failed</h1>
    <p style="color:#71717a;margin:0 0 1.5rem;font-size:.9rem">${message}</p>
    <button onclick="window.close()" style="background:#18181b;color:#fff;border:none;padding:.55rem 1.4rem;border-radius:.375rem;cursor:pointer;font-size:.875rem">Close this window</button>
  </div>
</body>
</html>`;
  return new NextResponse(html, { status: 401, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

export async function GET(req: NextRequest) {
  const secret = process.env.STAFF_PREVIEW_SECRET ?? "";
  if (!secret) {
    return errorPage("STAFF_PREVIEW_SECRET is not configured on the storefront service. Set the same value as on the API and redeploy.");
  }

  const token = req.nextUrl.searchParams.get("token") ?? "";
  const [mac, ts] = token.split("|");
  const age = Date.now() - Number(ts);
  let isValid = false;
  if (mac && ts && Number.isFinite(age) && age >= 0 && age < 5 * 60 * 1000) {
    const expected = createHmac("sha256", secret).update(`staff-preview:${ts}`).digest("hex");
    isValid = mac.length === expected.length && timingSafeEqual(Buffer.from(mac), Buffer.from(expected));
  }

  if (!isValid) {
    return errorPage("Token is invalid or has expired. Click &ldquo;Preview Storefront&rdquo; in the admin to generate a new one.");
  }

  const dest = req.nextUrl.clone();
  dest.pathname = "/";
  dest.search = "";
  const res = NextResponse.redirect(dest);
  res.cookies.set("np-staff-preview", "1", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
  return res;
}
