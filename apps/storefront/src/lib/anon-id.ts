/**
 * Anonymous visitor identity helpers. Deliberately NOT a "use client" module so both lib/analytics.ts and the
 * (server + client safe) API client can import it. Browser-only functions return null on the server.
 */
const ANON_KEY = "np_anon_id";
const SESSION_KEY = "np_session_id";

const uuid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

function readOrCreate(storage: Storage, key: string): string {
  let id = storage.getItem(key);
  if (!id) {
    id = uuid();
    storage.setItem(key, id);
  }
  return id;
}

export const generateAnonymousId = () => readOrCreate(window.localStorage, ANON_KEY);
export const generateSessionId = () => readOrCreate(window.sessionStorage, SESSION_KEY);

export { hasAnalyticsConsent, anonymousIdForHeader } from "./consent";
