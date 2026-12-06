import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import type { Request } from "express";
import type { AuthUser } from "../types/auth-user";
import { RateLimitService } from "./rate-limit.service";

/** Runs after JwtAuthGuard: per-principal tiers (ADMIN_GLOBAL, SETTINGS_WRITE, BLOG_IMPORT, REVIEW_SUBMIT). */
@Injectable()
export class UserRateLimitGuard implements CanActivate {
  constructor(private readonly limiter: RateLimitService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== "http") return true;
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser | null }>();
    const user = req.user;
    if (!user) return true;
    const p = req.path.replace(/^\/api\/v1/, "");
    const opt = { ip: req.ip, actor: user.id };
    if (user.type === "admin") {
      await this.limiter.consume("ADMIN_GLOBAL", user.id, opt);
      if (req.method !== "GET") {
        if (p === "/admin/settings") await this.limiter.consume("SETTINGS_WRITE", user.id, opt);
        if (p === "/admin/blog/import" || p.startsWith("/admin/blog/import/")) await this.limiter.consume("BLOG_IMPORT", user.id, opt);
      }
    } else if (user.type === "customer" && req.method === "POST" && /^\/products\/[^/]+\/reviews$/.test(p)) {
      await this.limiter.consume("REVIEW_SUBMIT", user.id, opt);
    }
    return true;
  }
}
