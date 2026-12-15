import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE } from "@/lib/auth-token";

// Optimistic gate: only checks that a session cookie exists (the API still enforces real auth).
const PUBLIC_ACCOUNT = ["/account/login", "/account/register", "/account/forgot-password", "/account/reset-password", "/account/verify-email", "/account/verify-phone"];
const GATED = ["/account", "/checkout"];

const isDev = process.env.NODE_ENV !== "production";
const API_ORIGIN = (() => { try { return new URL(process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").origin; } catch { return ""; } })();
const ADMIN_ORIGIN = (() => { try { return new URL(process.env.NEXT_PUBLIC_ADMIN_URL || "http://localhost:3002").origin; } catch { return ""; } })();

/** 128-bit random nonce, base64. (Edge runtime has no node:crypto — Web Crypto gives the same entropy.) */
function makeNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function buildCsp(nonce: string, allowFraming = false): string {
  const scriptHosts = [
    "https://connect.facebook.net", "https://www.facebook.com", "https://www.googletagmanager.com", "https://www.google-analytics.com",
    "https://snap.licdn.com", "https://analytics.tiktok.com", "https://s.pinimg.com", "https://bat.bing.com", "https://www.clarity.ms", "https://static.hotjar.com", "https://script.hotjar.com", "https://checkout.razorpay.com", "https://sdk.cashfree.com",
  ];
  const connectHosts = [
    API_ORIGIN, "https://www.google-analytics.com", "https://*.google-analytics.com", "https://*.analytics.google.com", "https://www.googletagmanager.com",
    "https://www.facebook.com", "https://connect.facebook.net", "https://analytics.tiktok.com", "https://ct.pinterest.com", "https://px.ads.linkedin.com",
    "https://bat.bing.com", "https://*.clarity.ms", "https://*.hotjar.com", "https://*.hotjar.io", "wss://*.hotjar.com", "https://api.razorpay.com", "https://lumberjack.razorpay.com", "https://api.cashfree.com", "https://sandbox.cashfree.com",
  ].filter(Boolean);
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' ${scriptHosts.join(" ")}${isDev ? " 'unsafe-eval'" : ""}`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "media-src 'self' https: blob:",
    `img-src 'self' data: blob: https: ${API_ORIGIN}`.trim(),
    `connect-src 'self' ${connectHosts.join(" ")}${isDev ? " ws://localhost:* http://localhost:*" : ""}`,
    "frame-src https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://api.razorpay.com https://checkout.razorpay.com https://sdk.cashfree.com https://payments.cashfree.com https://sandbox.cashfree.com https://www.googletagmanager.com https://td.doubleclick.net",
    allowFraming && ADMIN_ORIGIN ? `frame-ancestors ${ADMIN_ORIGIN}` : "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self' https://secure.payu.in https://test.payu.in https://secure.ccavenue.com https://test.ccavenue.com",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // Session gate for account / checkout pages.
  const gated = GATED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const isPublic = PUBLIC_ACCOUNT.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (gated && !isPublic && !req.cookies.get(REFRESH_COOKIE)?.value) {
    const url = req.nextUrl.clone();
    url.pathname = "/account/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  // Per-request CSP nonce. Server Components read it from the `x-nonce` request header and pass it to <Script nonce>.
  const nonce = makeNonce();
  // Preview routes are embedded in the admin iframe — allow framing from the admin origin.
  const allowFraming = pathname.startsWith("/preview/");
  const csp = buildCsp(nonce, allowFraming);
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  // REPORT-ONLY first: third-party pixels (Meta, GTM, TikTok, Pinterest, Razorpay…) inject scripts/frames we can't fully predict, and an
  // enforcing policy would silently break tracking or checkout. Violations show in the browser console; once clean over a full release
  // cycle (check every pixel + the Razorpay flow), rename the header to `Content-Security-Policy` to enforce.
  res.headers.set("Content-Security-Policy-Report-Only", csp);
  // Enforced (unlike the report-only policy above): only the admin origin may embed preview routes. Everything else stays
  // protected by X-Frame-Options: DENY from next.config.mjs.
  if (allowFraming) res.headers.set("Content-Security-Policy", `frame-ancestors ${ADMIN_ORIGIN || "'none'"}`);
  return res;
}

export const config = {
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico|api/).*)", missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }] }],
};
