import { NextResponse, type NextRequest } from "next/server";
import { sessionRoute } from "@/lib/server/auth-cookies";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: { statusCode: 400, message: "Invalid request body" } }, { status: 400 });
  // marketingConsent / whatsappConsent are collected by the form, but the API's register DTO does not accept them yet.
  // TODO(API): accept consent flags on register (or PATCH /customers/me) and persist them; until then they are not sent.
  const { marketingConsent: _consent, ...payload } = body;
  return sessionRoute(req, "/auth/register", payload);
}
