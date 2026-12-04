import { NextResponse, type NextRequest } from "next/server";
import { sessionRoute } from "@/lib/server/auth-cookies";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: { statusCode: 400, message: "Invalid request body" } }, { status: 400 });
  return sessionRoute(req, "/auth/login", body);
}
