import { NextResponse, type NextRequest } from "next/server";
import { sessionRoute } from "@/lib/server/auth-cookies";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: { statusCode: 400, message: "Invalid request body" } }, { status: 400 });
  // The API accepts boolean marketingConsent / whatsappConsent; coerce so anything else is simply "no consent".
  const payload = { ...body, marketingConsent: body.marketingConsent === true, whatsappConsent: body.whatsappConsent === true };
  return sessionRoute(req, "/auth/register", payload);
}
