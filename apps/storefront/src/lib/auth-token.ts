// The access token lives ONLY in memory (module scope in the browser). The refresh token is an
// httpOnly cookie managed by /api/auth/* route handlers, so JavaScript can never read it.
let accessToken: string | null = null;

export const getAccessToken = () => accessToken;
export const setAccessToken = (t: string | null) => {
  accessToken = t;
};

/** Non-httpOnly hint cookie set next to the refresh cookie, so we only attempt a silent refresh when a session may exist. */
export const SESSION_HINT_COOKIE = "np_session";
export const REFRESH_COOKIE = "np_refresh";
export const hasSessionHint = () => typeof document !== "undefined" && document.cookie.split("; ").some((c) => c.startsWith(`${SESSION_HINT_COOKIE}=`));
