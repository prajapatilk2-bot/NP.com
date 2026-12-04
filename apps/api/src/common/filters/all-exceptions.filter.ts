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
    const req = ctx.getRequest<{ method: string; url: string }>();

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

    if (status >= 500) {
      const err = exception instanceof Error ? exception : new Error(String(exception));
      this.logger.error(`${req.method} ${req.url} → ${status}: ${err.message}`, err.stack);
    }

    const body: ApiResponse = {
      success: false,
      error: { statusCode: status, message, ...(code ? { code } : {}), ...(details ? { details } : {}) },
      path: req.url,
      timestamp: new Date().toISOString(),
    };
    if (!res.headersSent) res.status(status).json(body);
  }
}
