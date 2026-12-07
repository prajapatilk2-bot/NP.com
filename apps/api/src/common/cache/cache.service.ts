import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Redis } from "ioredis";

/**
 * Thin Redis wrapper for caches and counters. Every method swallows Redis errors (and fails fast when Redis is
 * down, because the offline queue is disabled), so a cache outage degrades to "no cache" and never breaks a request.
 */
@Injectable()
export class CacheService implements OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);
  private readonly redis: Redis;
  private lastLogged = 0;

  constructor(config: ConfigService) {
    this.redis = new Redis(config.getOrThrow<string>("redis.url"), { maxRetriesPerRequest: 1, enableOfflineQueue: false });
    this.redis.on("error", (e: Error) => {
      if (Date.now() - this.lastLogged < 30_000) return;
      this.lastLogged = Date.now();
      this.logger.warn(`cache redis error (suppressed for 30s): ${e.message}`);
    });
  }

  onModuleDestroy() {
    this.redis.disconnect();
  }

  async getJson<T>(key: string): Promise<T | null> {
    try {
      const raw = await this.redis.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await this.redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
    } catch {
      /* cache is best-effort */
    }
  }

  /** SET NX EX — true when this caller won the key (use for "send once" dedup). Fails open (true) if Redis is down. */
  async setIfAbsent(key: string, ttlSeconds: number): Promise<boolean> {
    try { return (await this.redis.set(key, "1", "EX", ttlSeconds, "NX")) === "OK"; } catch { return true; }
  }

  async del(...keys: string[]): Promise<void> {
    if (!keys.length) return;
    try {
      await this.redis.del(...keys);
    } catch {
      /* cache is best-effort */
    }
  }

  /** Atomically adds to hash counters and returns the new values. Returns null if Redis is unavailable. */
  async hincr(key: string, field: string, by: number, ttlSeconds: number): Promise<number | null> {
    try {
      const n = await this.redis.hincrby(key, field, by);
      await this.redis.expire(key, ttlSeconds);
      return n;
    } catch {
      return null;
    }
  }

  async hgetall(key: string): Promise<Record<string, string>> {
    try {
      return await this.redis.hgetall(key);
    } catch {
      return {};
    }
  }

  async hset(key: string, values: Record<string, string | number>, ttlSeconds: number): Promise<void> {
    try {
      await this.redis.hset(key, values);
      await this.redis.expire(key, ttlSeconds);
    } catch {
      /* best-effort */
    }
  }
}

export const customer360Key = (customerId: string) => `customer360:${customerId}`;
