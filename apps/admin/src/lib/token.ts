/**
 * Admin access token. Kept in a SameSite=Strict cookie so the middleware can gate routes and reloads survive;
 * it is readable by JS (needed for the Authorization header).
 * TODO(hardening): move to an httpOnly BFF cookie like the storefront once admin refresh tokens exist.
 */
export const TOKEN_COOKIE = "np_admin_token";
let memory: string | null = null;

export function getToken(): string | null {
  if (memory) return memory;
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${TOKEN_COOKIE}=([^;]*)`));
  memory = m ? decodeURIComponent(m[1] as string) : null;
  return memory;
}

export function setToken(token: string, maxAgeSeconds = 60 * 60 * 12) {
  memory = token;
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${TOKEN_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Strict${secure}`;
}

export function clearToken() {
  memory = null;
  if (typeof document !== "undefined") document.cookie = `${TOKEN_COOKIE}=; Path=/; Max-Age=0; SameSite=Strict`;
}
