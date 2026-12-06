import { CallHandler, ExecutionContext, HttpException, Injectable, NestInterceptor } from "@nestjs/common";
import type { Request, Response } from "express";
import { Observable, tap } from "rxjs";
import { SecurityAuditService } from "../security/security-audit.service";
import type { AuthUser } from "../types/auth-user";

/** Logs every /admin/* call as ADMIN_API_CALL {method, path, adminId, ip, statusCode} (fire-and-forget). */
@Injectable()
export class AdminAuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: SecurityAuditService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== "http") return next.handle();
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser | null; id?: string }>();
    const res = ctx.switchToHttp().getResponse<Response>();
    if (!/^\/api\/v1\/admin(\/|$)/.test(req.path) || req.user?.type !== "admin") return next.handle();
    const emit = (statusCode: number) =>
      this.audit.log("ADMIN_API_CALL", { actor: req.user!.id, actorType: "admin", ip: req.ip, userAgent: req.get("user-agent"), severity: "INFO", metadata: { method: req.method, path: req.path, adminId: req.user!.id, ip: req.ip, statusCode, requestId: req.id } });
    return next.handle().pipe(tap({ next: () => emit(res.statusCode), error: (e: unknown) => emit(e instanceof HttpException ? e.getStatus() : 500) }));
  }
}
