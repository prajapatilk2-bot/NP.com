"use client";

import type { ReactNode } from "react";
import { useAdminRole } from "@/hooks/useAdminRole";
import type { AdminRole } from "@/types/api";

/** Renders nothing for insufficient roles (SUPER_ADMIN always passes). Wrap every mutate control with it. */
export function RequireRole({ role, children, fallback = null }: { role: AdminRole[]; children: ReactNode; fallback?: ReactNode }) {
  const { hasRole } = useAdminRole();
  return <>{hasRole(role) ? children : fallback}</>;
}
