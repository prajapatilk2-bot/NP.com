import type { AdminRole } from "@nutropact/database";

export type AuthUserType = "customer" | "admin";

/** Attached to request.user by JwtStrategy. */
export interface AuthUser {
  id: string;
  email: string;
  type: AuthUserType;
  role?: AdminRole;
  /** Admin only: 2FA enabled on the account, and whether this session passed the TOTP step. */
  twoFaEnabled?: boolean;
  mfa?: boolean;
}

export interface JwtPayload {
  sub: string;
  email: string;
  type: AuthUserType;
  role?: AdminRole;
  /** Set after TOTP verification (admins). */
  mfa?: boolean;
  scope?: string;
}
