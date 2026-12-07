"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import * as authApi from "@/lib/api/auth";
import { refreshSession } from "@/lib/api/client";
import { hasSessionHint } from "@/lib/auth-token";
import type { ApiResult } from "@/lib/api/client";
import type { AuthSession, Customer, PendingRegistration } from "@/types/api";

interface AuthContextValue {
  user: Customer | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<ApiResult<AuthSession>>;
  register: (input: authApi.RegisterInput) => Promise<ApiResult<AuthSession | PendingRegistration>>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Customer | null>(null);
  // Only "loading" if a session might exist; anonymous visitors skip the refresh round-trip entirely.
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (hasSessionHint()) {
        const s = await refreshSession(); // silent refresh from the httpOnly cookie
        if (!cancelled && s?.user) setUser(s.user);
      }
      if (!cancelled) setIsLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback<AuthContextValue["login"]>(async (email, password) => {
    const r = await authApi.login(email, password);
    if (r.data) setUser(r.data.user);
    return r;
  }, []);

  const register = useCallback<AuthContextValue["register"]>(async (input) => {
    const r = await authApi.register(input);
    if (r.data && "user" in r.data) setUser(r.data.user);
    return r;
  }, []);

  const logout = useCallback(async () => {
    await authApi.logout();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, isLoading, login, register, logout }), [user, isLoading, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
