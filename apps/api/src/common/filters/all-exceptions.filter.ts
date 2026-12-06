import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import type { Response } from "express";
import type { ApiResponse } from "../types/api-response";
import { mapPrismaError } from "./prisma-exception.filter";

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger("Exceptions");

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<{ method: string; url: string; id?: string }>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = "Internal server error";
    let code: string | undefined;
    let details: unknown;

    const prisma = mapPrismaError(exception);
    if (prisma) {
      ({ status, message, code } = prisma);
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      if (typeof r === "string") message = r;
      else {
        const o = r as Record<string, unknown>;
        message = (o.message as string | string[]) ?? exception.message;
        code = typeof o.code === "string" ? o.code : undefined;
        const { message: _m, error: _e, statusCode: _s, code: _c, ...rest } = o;
        if (Object.keys(rest).length) details = rest;
      }
    }

    // Non-Nest errors that carry an HTTP status (body-parser: 413 payload too large, 400 malformed JSON...).
    const httpLike = exception as { status?: unknown; statusCode?: unknown; type?: unknown };
    if (!prisma && !(exception instanceof HttpException)) {
      const st = Number(httpLike.status ?? httpLike.statusCode);
      if (Number.isInteger(st) && st >= 400 && st < 500) {
        status = st;
        message = st === 413 ? "Payload too large" : st === 400 ? "Malformed request body" : "Bad request";
      }
    }

    if (status >= 500) {
      const err = exception instanceof Error ? exception : new Error(String(exception));
      this.logger.error(`[${req.id ?? "-"}] ${req.method} ${req.url} → ${status}: ${err.message}`, err.stack);
    }

    // 429: the generic body only — never the tier or the limit. Retry-After tells clients when to come back.
    if (status === 429) {
      const ra = (details as { retryAfter?: number } | undefined)?.retryAfter;
      if (ra && !res.headersSent) res.setHeader("Retry-After", String(ra));
      message = "Too many requests. Please try again later.";
      details = undefined;
    }

    // Unhandled errors (not a deliberate HttpException): never leak stack / paths / SQL — full details are logged above.
    if (status >= 500 && !(exception instanceof HttpException)) message = "Internal server error";

    const body: ApiResponse & { statusCode?: number; message?: string | string[]; requestId?: string } = {
      ...(status === 429 ? { statusCode: 429, message } : {}),
      ...(req.id ? { requestId: req.id } : {}),
      success: false,
      error: { statusCode: status, message, ...(code ? { code } : {}), ...(details ? { details } : {}) },
      path: req.url,
      timestamp: new Date().toISOString(),
    };
    if (!res.headersSent) res.status(status).json(body);
  }
}
