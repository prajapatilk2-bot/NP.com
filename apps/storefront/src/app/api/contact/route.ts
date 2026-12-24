import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const API_BASE = (process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");
const VISITOR_IP_SECRET = process.env.X_VISITOR_IP_SECRET ?? "";

/** Best-effort real client IP from the request (Next.js edge sets x-forwarded-for). */
function clientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for") ?? "";
  const first = xff.split(",")[0]?.trim();
  if (first) return first;
  const realIp = req.headers.get("x-real-ip") ?? "";
  if (realIp) return realIp;
  return "unknown";
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const res = await fetch(`${API_BASE}/public/contact`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Visitor-IP": clientIp(req),
        ...(VISITOR_IP_SECRET ? { "X-Visitor-IP-Secret": VISITOR_IP_SECRET } : {}),
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    return new NextResponse(text, { status: res.status, headers: { "Content-Type": "application/json" } });
  } catch {
    return new NextResponse(JSON.stringify({ message: "Contact form submission failed" }), { status: 502 });
  }
}
