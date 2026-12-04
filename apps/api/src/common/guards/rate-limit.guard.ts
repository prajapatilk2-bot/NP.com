import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable, OnModuleDestroy, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  /** Bucket name; routes sharing a bucket share the counter. */
  bucket: string;
}
export const RATE_LIMIT_KEY = "rateLimit";
export const RateLimit = (opts: RateLimitOptions) => SetMetadata(RATE_LIMIT_KEY, opts);

/**
 * Simple in-memory fixed-window limiter keyed by bucket + client IP.
 * TODO(Phase 2): Redis-backed so limits hold across multiple API instances.
 */
@Injectable()
export class RateLimitGuard implements CanActivate, OnModuleDestroy {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  private readonly sweeper = setInterval(() => this.sweep(), 60_000);

  constructor(private readonly reflector: Reflector) {
    this.sweeper.unref();
  }

  onModuleDestroy() {
    clearInterval(this.sweeper);
  }

  canActivate(context: ExecutionContext): boolean {
    const opts = this.reflector.getAllAndOverride<RateLimitOptions | undefined>(RATE_LIMIT_KEY, [context.getHandler(), context.getClass()]);
    if (!opts) return true;
    const req = context.switchToHttp().getRequest<Request>();
    const key = `${opts.bucket}:${req.ip ?? "unknown"}`;
    const now = Date.now();
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + opts.windowMs });
      return true;
    }
    entry.count += 1;
    if (entry.count > opts.limit) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      throw new HttpException({ message: "Too many attempts. Please try again later.", retryAfterSeconds: retryAfter }, HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }

  private sweep() {
    const now = Date.now();
    for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
  }
}
