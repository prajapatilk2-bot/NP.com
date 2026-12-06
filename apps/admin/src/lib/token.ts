/**
 * Admin access token. Kept in a SameSite=Strict cookie so the middleware can gate routes and reloads survive;
 * the JWT itself lives 10 minutes (refreshed silently; session capped at 8 h by the refresh token); it is readable by JS (needed for the Authorization header).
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

export function setToken(token: string, maxAgeSeconds = 8 * 3600) {
  memory = token;
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${TOKEN_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Strict${secure}`;
}

export const REFRESH_COOKIE = "np_admin_refresh";
const readCookie = (name: string) => {
  const m = typeof document === "undefined" ? null : document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1] as string) : null;
};
export const getRefreshToken = () => readCookie(REFRESH_COOKIE);
export function setRefreshToken(token: string) {
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${REFRESH_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${8 * 3600}; SameSite=Strict${secure}`;
}

export function clearToken() {
  memory = null;
  if (typeof document !== "undefined") {
    document.cookie = `${TOKEN_COOKIE}=; Path=/; Max-Age=0; SameSite=Strict`;
    document.cookie = `${REFRESH_COOKIE}=; Path=/; Max-Age=0; SameSite=Strict`;
  }
}
