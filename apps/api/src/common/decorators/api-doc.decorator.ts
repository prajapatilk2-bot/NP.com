import { applyDecorators, HttpStatus, Type } from "@nestjs/common";
import { ApiOperation, ApiResponse } from "@nestjs/swagger";

interface ApiDocOptions {
  /** Success status (default 200). */
  status?: number;
  description?: string;
  type?: Type<unknown> | [Type<unknown>];
  /** Extra documented error statuses. */
  errors?: number[];
}

const ERROR_TEXT: Record<number, string> = {
  400: "Validation failed / bad request",
  401: "Authentication required or invalid token",
  403: "Insufficient permissions",
  404: "Resource not found",
  409: "Conflict",
  429: "Too many requests",
  502: "Upstream provider error",
  503: "Service unavailable / not configured",
};

/** Applies @ApiOperation plus @ApiResponse for the success status and each listed error. */
export function ApiDoc(summary: string, opts: ApiDocOptions = {}) {
  const status = opts.status ?? HttpStatus.OK;
  const decorators = [
    ApiOperation({ summary }),
    ApiResponse({ status, description: opts.description ?? "Success", type: opts.type as Type<unknown> | undefined }),
    ...(opts.errors ?? []).map((s) => ApiResponse({ status: s, description: ERROR_TEXT[s] ?? "Error" })),
  ];
  return applyDecorators(...decorators);
}
