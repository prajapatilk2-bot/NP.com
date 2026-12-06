"use client";

import { useEffect, useRef } from "react";
import { getAdminMe } from "@/lib/api/auth";
import { useAuth } from "@/context/AuthContext";

const INACTIVITY_MS = 20 * 60_000;
const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "click"] as const;

/**
 * Admin session hygiene.
 *  - lastActivity is kept in memory only; checked every minute; after 20 minutes without input the admin is logged out
 *    ("Session expired due to inactivity." on the login page).
 *  - When the window regains focus the session is re-validated with GET /admin/auth/me (a 401 sends the admin to /login,
 *    handled by apiFetch after its silent token refresh fails).
 */
export function useSessionGuard(enabled: boolean) {
  const { logout } = useAuth();
  const last = useRef(Date.now());
  useEffect(() => {
    if (!enabled) return;
    last.current = Date.now();
    const touch = () => { last.current = Date.now(); };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = window.setInterval(() => { if (Date.now() - last.current >= INACTIVITY_MS) logout("inactive"); }, 60_000);
    const onFocus = () => {
      if (Date.now() - last.current >= INACTIVITY_MS) { logout("inactive"); return; }
      void getAdminMe(); // 401 → apiFetch refreshes or redirects to /login
    };
    window.addEventListener("focus", onFocus);
    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, touch));
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [enabled, logout]);
}
