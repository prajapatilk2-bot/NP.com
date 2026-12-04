import type { AdminRole } from "@nutropact/database";

export type AuthUserType = "customer" | "admin";

/** Attached to request.user by JwtStrategy. */
export interface AuthUser {
  id: string;
  email: string;
  type: AuthUserType;
  role?: AdminRole;
}

export interface JwtPayload {
  sub: string;
  email: string;
  type: AuthUserType;
  role?: AdminRole;
}
