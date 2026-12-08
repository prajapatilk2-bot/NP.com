import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const secret = process.env.STAFF_PREVIEW_SECRET ?? "";
  const [mac, ts] = token.split("|");
  const age = Date.now() - Number(ts);
  let isValid = false;
  if (mac && ts && secret && Number.isFinite(age) && age >= 0 && age < 5 * 60 * 1000) {
    const expected = createHmac("sha256", secret).update(`staff-preview:${ts}`).digest("hex");
    isValid = mac.length === expected.length && timingSafeEqual(Buffer.from(mac), Buffer.from(expected));
  }

  if (!isValid) {
    return NextResponse.json({ error: "Invalid or expired token" }, { status: 401 });
  }

  const res = NextResponse.redirect(new URL("/", req.url));
  res.cookies.set("np-staff-preview", "1", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
  return res;
}
