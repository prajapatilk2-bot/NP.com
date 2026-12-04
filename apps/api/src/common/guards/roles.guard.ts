import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AdminRole } from "@nutropact/database";
import type { Request } from "express";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator";
import { ROLES_KEY } from "../decorators/roles.decorator";
import type { AuthUser } from "../types/auth-user";

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const roles = this.reflector.getAllAndOverride<AdminRole[] | undefined>(ROLES_KEY, targets);
    // Safety net: anything under /admin/ is admin-only even if a controller forgot @Roles().
    const isAdminRoute = /\/admin(\/|$)/.test(req.path);
    if (!roles?.length && !isAdminRoute) return true;

    const user = req.user;
    if (!user) throw new UnauthorizedException("Authentication required");
    if (user.type !== "admin" || !user.role) throw new ForbiddenException("Admin access required");
    if (user.role === AdminRole.SUPER_ADMIN || !roles?.length) return true;
    if (!roles.includes(user.role)) throw new ForbiddenException("Insufficient role for this action");
    return true;
  }
}
