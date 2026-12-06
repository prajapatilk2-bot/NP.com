import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from "@nestjs/common";
import type { Request } from "express";
import { Observable, tap } from "rxjs";

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger("HTTP");

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request & { id?: string }>();
    const started = Date.now();
    // Log the path only (no query string / body: may contain emails, tokens).
    return next.handle().pipe(tap({ next: () => this.logger.log(`[${req.id ?? "-"}] ${req.method} ${req.path} ${Date.now() - started}ms`) }));
  }
}
