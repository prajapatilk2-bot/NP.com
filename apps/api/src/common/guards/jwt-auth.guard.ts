import { ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator";
import type { AuthUser } from "../types/auth-user";

/**
 * Applied globally. On @Public() routes a valid token is still honoured (optional auth,
 * used by cart/orders/coupons), but a missing or bad token never fails the request.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard("jwt") {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  private isPublic(context: ExecutionContext): boolean {
    return !!this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()]);
  }

  override handleRequest<TUser = AuthUser>(err: unknown, user: TUser | false, _info: unknown, context: ExecutionContext): TUser {
    if (this.isPublic(context)) return (user || null) as TUser;
    if (err || !user) throw err instanceof Error ? err : new UnauthorizedException("Authentication required");
    return user;
  }
}
