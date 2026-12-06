"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { adminLogin, adminLogout, adminTotpVerify, getAdminMe, type AdminSession, type LoginResponse } from "@/lib/api/auth";
import type { ApiResult } from "@/lib/api/client";
import { getToken } from "@/lib/token";
import type { AdminUser } from "@/types/api";

interface AuthValue {
  admin: (AdminUser & { firstLogin?: boolean }) | null;
  isLoading: boolean;
  /** Step 1. Resolves with a session, or { requiresTotp, tempToken } when the account has 2FA enabled. */
  login: (email: string, password: string) => Promise<ApiResult<LoginResponse>>;
  /** Step 2 (2FA accounts): temp token + 6-digit code. */
  verifyTotp: (tempToken: string, code: string) => Promise<ApiResult<AdminSession>>;
  /** Re-reads the admin (e.g. after enabling/disabling 2FA). */
  refresh: () => Promise<void>;
  logout: (reason?: "inactive") => void;
}
const Ctx = createContext<AuthValue | null>(null);

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth must be used inside <AuthProvider>");
  return c;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [admin, setAdmin] = useState<AuthValue["admin"]>(null);
  const [isLoading, setLoading] = useState(true);

  useEffect(() => {
    if (!getToken()) { setLoading(false); return; }
    getAdminMe().then((r) => { if (r.data) setAdmin(r.data); setLoading(false); });
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const r = await adminLogin(email, password);
    if (r.data && "accessToken" in r.data) setAdmin(r.data.user);
    return r;
  }, []);
  const verifyTotp = useCallback(async (tempToken: string, code: string) => {
    const r = await adminTotpVerify(tempToken, code);
    if (r.data) setAdmin(r.data.user);
    return r;
  }, []);
  const refresh = useCallback(async () => { const r = await getAdminMe(); if (r.data) setAdmin((a) => ({ ...r.data, firstLogin: a?.firstLogin })); }, []);
  const logout = useCallback((reason?: "inactive") => { adminLogout(); setAdmin(null); window.location.assign(reason ? `/login?reason=${reason}` : "/login"); }, []);

  const value = useMemo(() => ({ admin, isLoading, login, verifyTotp, refresh, logout }), [admin, isLoading, login, verifyTotp, refresh, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
