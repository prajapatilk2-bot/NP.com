import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import type { AuthUser } from "../types/auth-user";

export const REQUIRE_2FA_KEY = "require2fa";
/** `strict`: admins WITHOUT 2FA enabled are refused too (security actions). Otherwise enforcement is ADMIN_ENFORCE_2FA (default on in production). */
export const Require2fa = (opts: { strict?: boolean } = {}) => SetMetadata(REQUIRE_2FA_KEY, opts);

/**
 * Guards sensitive admin endpoints. If the admin has 2FA enabled the access token must carry `mfa: true`
 * (issued only after /admin/auth/totp/verify). Use with `@UseGuards(Totp2faGuard)` + optionally `@Require2fa({strict:true})`.
 */
@Injectable()
export class Totp2faGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser | null }>();
    const user = req.user;
    if (!user || user.type !== "admin") return true; // auth/role guards handle those
    const opts = this.reflector.getAllAndOverride<{ strict?: boolean } | undefined>(REQUIRE_2FA_KEY, [ctx.getHandler(), ctx.getClass()]) ?? {};
    if (user.twoFaEnabled) {
      if (!user.mfa) throw new ForbiddenException("Two-factor verification required");
      return true;
    }
    const enforce = opts.strict || (process.env.ADMIN_ENFORCE_2FA ?? (process.env.NODE_ENV === "production" ? "true" : "false")) === "true";
    if (enforce) throw new ForbiddenException("Two-factor authentication must be enabled for this action. Set it up under Security → 2FA.");
    return true;
  }
}
