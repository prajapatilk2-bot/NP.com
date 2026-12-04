import { AdminRole } from "@nutropact/database";

/** Any admin account may read admin data. */
export const ADMIN_READ: AdminRole[] = [AdminRole.SUPER_ADMIN, AdminRole.ADMIN, AdminRole.MANAGER, AdminRole.VIEWER];
/** Mutations: ADMIN or MANAGER (SUPER_ADMIN always passes RolesGuard). */
export const ADMIN_WRITE: AdminRole[] = [AdminRole.SUPER_ADMIN, AdminRole.ADMIN, AdminRole.MANAGER];
/** Money-moving / destructive operations. */
export const ADMIN_ONLY: AdminRole[] = [AdminRole.SUPER_ADMIN, AdminRole.ADMIN];
