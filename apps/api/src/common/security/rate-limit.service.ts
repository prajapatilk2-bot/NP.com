import { HttpException, Inject, Injectable, OnModuleInit } from "@nestjs/common";
import type { Redis } from "ioredis";
import { RateLimiterMemory, RateLimiterRedis, type RateLimiterAbstract } from "rate-limiter-flexible";
import { SECURITY_REDIS } from "./redis.provider";
import { SecurityAuditService } from "./security-audit.service";

export type Tier =
  | "GLOBAL" | "AUTH_LOGIN_IP" | "AUTH_LOGIN_EMAIL" | "AUTH_OTP" | "REGISTRATION" | "PASSWORD_RESET"
  | "REVIEW_SUBMIT" | "BLOG_IMPORT" | "SETTINGS_WRITE" | "API_FEEDS" | "ADMIN_GLOBAL" | "TOTP_VERIFY"
  | "CONTACT";

const MIN = 60, HOUR = 3600;
const DEFS: Record<Tier, { points: number; duration: number }> = {
  GLOBAL: { points: Number(process.env.RATE_LIMIT_GLOBAL_PER_MIN) || 300, duration: MIN },
  AUTH_LOGIN_IP: { points: 10, duration: 15 * MIN },
  AUTH_LOGIN_EMAIL: { points: 5, duration: 15 * MIN },
  AUTH_OTP: { points: 3, duration: 5 * MIN },
  REGISTRATION: { points: 5, duration: HOUR },
  PASSWORD_RESET: { points: 3, duration: HOUR },
  REVIEW_SUBMIT: { points: 2, duration: HOUR },
  BLOG_IMPORT: { points: 5, duration: HOUR },
  SETTINGS_WRITE: { points: 20, duration: MIN },
  API_FEEDS: { points: 60, duration: HOUR },
  ADMIN_GLOBAL: { points: 500, duration: MIN },
  TOTP_VERIFY: { points: 5, duration: 5 * MIN },
  CONTACT: { points: 5, duration: MIN }, // 5 contact form submissions per minute per IP
};

export const TOO_MANY = "Too many requests. Please try again later.";

/**
 * Redis-backed tiered limiter (rate-limiter-flexible). Keys: `rl:{tier}:{identifier}`.
 * Falls back to an in-process limiter if Redis is unavailable (insurance). Responses never reveal the tier or the limit.
 */
@Injectable()
export class RateLimitService implements OnModuleInit {
  private readonly limiters = new Map<Tier, RateLimiterAbstract>();
  constructor(@Inject(SECURITY_REDIS) private readonly redis: Redis, private readonly audit: SecurityAuditService) {}

  async onModuleInit() {
    // Non-production: start every boot with clean counters so restarting the API between test suites is safe.
    if (process.env.NODE_ENV !== "production") await this.clear(["rl:*", "lockout:*", "ipfail:*", "ip_block:*"]);
  }

  private limiter(tier: Tier): RateLimiterAbstract {
    let l = this.limiters.get(tier);
    if (!l) {
      const d = DEFS[tier];
      l = new RateLimiterRedis({
        storeClient: this.redis, keyPrefix: `rl:${tier}`, points: d.points, duration: d.duration,
        insuranceLimiter: new RateLimiterMemory({ points: d.points, duration: d.duration, keyPrefix: `rl:${tier}` }),
      });
      this.limiters.set(tier, l);
    }
    return l;
  }

  /** Consumes one point; throws HTTP 429 (generic body + Retry-After) when exhausted and logs RATE_LIMIT_HIT. */
  async consume(tier: Tier, identifier: string, ctx: { ip?: string; actor?: string } = {}): Promise<void> {
    try {
      await this.limiter(tier).consume(identifier);
    } catch (e) {
      const ms = (e as { msBeforeNext?: number })?.msBeforeNext;
      if (typeof ms !== "number") return; // limiter infrastructure error → fail open
      this.audit.log("RATE_LIMIT_HIT", { ip: ctx.ip, actor: ctx.actor, metadata: { tier, ip: ctx.ip, identifier } });
      throw this.tooMany(Math.max(1, Math.ceil(ms / 1000)));
    }
  }

  /** Reward/forgive nothing; read-only check used for failure-counting tiers. */
  async isBlocked(tier: Tier, identifier: string): Promise<number | null> {
    try {
      const r = await this.limiter(tier).get(identifier);
      return r && r.remainingPoints <= 0 ? Math.max(1, Math.ceil(r.msBeforeNext / 1000)) : null;
    } catch { return null; }
  }

  tooMany(retryAfterSeconds: number) {
    return new HttpException({ statusCode: 429, message: TOO_MANY, retryAfter: retryAfterSeconds }, 429);
  }

  async clear(patterns: string[]) {
    try {
      for (const p of patterns) {
        const keys = await this.redis.keys(p);
        if (keys.length) await this.redis.del(...keys);
      }
    } catch { /* best effort */ }
  }
}
