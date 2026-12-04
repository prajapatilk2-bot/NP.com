"use client";

import { useAuth } from "@/context/AuthContext";
import type { AdminRole } from "@/types/api";

/** Role groups mirror the API (ADMIN_WRITE / ADMIN_ONLY). The API still enforces them; this only hides UI. */
export const WRITE_ROLES: AdminRole[] = ["SUPER_ADMIN", "ADMIN", "MANAGER"];
export const ADMIN_ROLES: AdminRole[] = ["SUPER_ADMIN", "ADMIN"];

export function useAdminRole() {
  const { admin } = useAuth();
  const role = admin?.role ?? null;
  const hasRole = (roles: AdminRole[]) => !!role && (role === "SUPER_ADMIN" || roles.includes(role));
  return { role, hasRole, canWrite: hasRole(WRITE_ROLES), isAdmin: hasRole(ADMIN_ROLES) };
}
