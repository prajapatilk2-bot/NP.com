"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { adminLogin, adminLogout, getAdminMe } from "@/lib/api/auth";
import type { ApiResult } from "@/lib/api/client";
import { getToken } from "@/lib/token";
import type { AdminUser } from "@/types/api";

interface AuthValue {
  admin: AdminUser | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<ApiResult<{ accessToken: string; refreshToken: string; user: AdminUser }>>;
  logout: () => void;
}
const Ctx = createContext<AuthValue | null>(null);

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth must be used inside <AuthProvider>");
  return c;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [isLoading, setLoading] = useState(true);

  useEffect(() => {
    if (!getToken()) { setLoading(false); return; }
    getAdminMe().then((r) => { if (r.data) setAdmin(r.data); setLoading(false); });
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const r = await adminLogin(email, password);
    if (r.data) setAdmin(r.data.user);
    return r;
  }, []);
  const logout = useCallback(() => { adminLogout(); setAdmin(null); window.location.assign("/login"); }, []);

  const value = useMemo(() => ({ admin, isLoading, login, logout }), [admin, isLoading, login, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
