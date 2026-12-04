import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from "@nestjs/common";
import { Prisma } from "@nutropact/database";
import type { Response } from "express";
import type { ApiResponse } from "../types/api-response";

export interface MappedError {
  status: number;
  message: string;
  code: string;
}

/** Maps known Prisma errors to HTTP semantics (P2002→409, P2025→404, P2003→409/400...). */
export function mapPrismaError(e: unknown): MappedError | null {
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    switch (e.code) {
      case "P2002": {
        const target = (e.meta?.target as string[] | string | undefined) ?? "field";
        const fields = Array.isArray(target) ? target.join(", ") : String(target);
        return { status: HttpStatus.CONFLICT, message: `A record with this ${fields} already exists`, code: "UNIQUE_CONSTRAINT" };
      }
      case "P2025":
        return { status: HttpStatus.NOT_FOUND, message: "Record not found", code: "NOT_FOUND" };
      case "P2003":
        return { status: HttpStatus.CONFLICT, message: "Operation violates a relation constraint (referenced record missing or still in use)", code: "FOREIGN_KEY" };
      case "P2034":
        return { status: HttpStatus.CONFLICT, message: "Concurrent update conflict, please retry", code: "WRITE_CONFLICT" };
      default:
        return null;
    }
  }
  if (e instanceof Prisma.PrismaClientValidationError) {
    return { status: HttpStatus.BAD_REQUEST, message: "Invalid data supplied", code: "VALIDATION" };
  }
  return null;
}

@Catch(Prisma.PrismaClientKnownRequestError, Prisma.PrismaClientValidationError)
export class PrismaExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<{ url: string }>();
    const mapped = mapPrismaError(exception) ?? { status: HttpStatus.INTERNAL_SERVER_ERROR, message: "Database error", code: "DB_ERROR" };
    const body: ApiResponse = {
      success: false,
      error: { statusCode: mapped.status, message: mapped.message, code: mapped.code },
      path: req.url,
      timestamp: new Date().toISOString(),
    };
    res.status(mapped.status).json(body);
  }
}
