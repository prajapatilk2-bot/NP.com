import { ConfigService } from "@nestjs/config";
import { Redis } from "ioredis";

export const SECURITY_REDIS = Symbol("SECURITY_REDIS");

/** Dedicated Redis connection for rate limits / lockouts / IP blocks. Fails fast (no offline queue) so callers can fail open. */
export const securityRedisProvider = {
  provide: SECURITY_REDIS,
  inject: [ConfigService],
  useFactory: (config: ConfigService): Redis => {
    const r = new Redis(config.getOrThrow<string>("redis.url"), { maxRetriesPerRequest: 1, enableOfflineQueue: false });
    let last = 0;
    r.on("error", (e: Error) => {
      if (Date.now() - last > 30_000) { last = Date.now(); console.warn(`[security] redis error (suppressed 30s): ${e.message}`); }
    });
    return r;
  },
};
