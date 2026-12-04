import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { Observable, map } from "rxjs";

/** Keys that must never leave the API, at any depth. */
const FORBIDDEN_KEYS = new Set(["passwordHash", "twoFaSecret"]);

function isPlain(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== "object") return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

export function sanitize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitize);
  if (isPlain(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (!FORBIDDEN_KEYS.has(k)) out[k] = sanitize(v);
    return out;
  }
  return value; // Date, Prisma.Decimal, primitives… untouched
}

/**
 * Strips secrets from every response. Deliberately does NOT wrap payloads in an envelope so
 * documented shapes ({ data,total,… }, { accessToken,… }) are returned exactly as specified.
 */
@Injectable()
export class TransformInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map(sanitize));
  }
}
