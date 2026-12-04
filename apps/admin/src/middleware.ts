import { NextResponse, type NextRequest } from "next/server";

/** Cheap gate: no token cookie → /login. The API still authorises every call; this only avoids rendering the shell. */
export function middleware(req: NextRequest) {
  if (req.cookies.get("np_admin_token")?.value) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = req.nextUrl.pathname === "/" ? "" : `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!login|_next/static|_next/image|favicon.ico).*)"] };
