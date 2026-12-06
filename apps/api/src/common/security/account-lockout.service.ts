import { Inject, Injectable } from "@nestjs/common";
import type { Redis } from "ioredis";
import { SECURITY_REDIS } from "./redis.provider";
import { SecurityAuditService } from "./security-audit.service";

const DAY = 86_400;
const IP_FAIL_LIMIT = 30, IP_FAIL_WINDOW = 15 * 60, IP_BLOCK_TTL = 3600;
const norm = (e: string) => e.trim().toLowerCase();

interface LockState { fails: number; lockedUntil: number }

/**
 * Progressive account lockout (Redis `lockout:{email}`, TTL 24h, reset on success): 5 failures → 15 min,
 * 10 → 1 h, 20 → 24 h (admin unlock). Plus IP blocking: 30 failed logins from one IP in 15 min → `ip_block:{ip}` for 1 h.
 * Callers always answer 401 "Invalid credentials." — a lock is never revealed. Redis outages fail open.
 */
@Injectable()
export class AccountLockoutService {
  constructor(@Inject(SECURITY_REDIS) private readonly redis: Redis, private readonly audit: SecurityAuditService) {}

  private async state(email: string): Promise<LockState> {
    try {
      const raw = await this.redis.get(`lockout:${norm(email)}`);
      return raw ? (JSON.parse(raw) as LockState) : { fails: 0, lockedUntil: 0 };
    } catch { return { fails: 0, lockedUntil: 0 }; }
  }

  async isLocked(email: string): Promise<boolean> {
    return (await this.state(email)).lockedUntil > Date.now();
  }

  /** Records a failed attempt; returns true if this failure (re)locked the account. */
  async recordFailure(email: string, ip?: string, actorType: "admin" | "customer" = "customer"): Promise<boolean> {
    const e = norm(email);
    const s = await this.state(e);
    s.fails += 1;
    const lockSecs = s.fails >= 20 ? DAY : s.fails >= 10 ? 3600 : s.fails >= 5 ? 900 : 0;
    if (lockSecs) s.lockedUntil = Date.now() + lockSecs * 1000;
    try { await this.redis.set(`lockout:${e}`, JSON.stringify(s), "EX", DAY); } catch { /* fail open */ }
    this.audit.log("LOGIN_FAILED", { actor: e, actorType, ip, metadata: { attempts: s.fails } });
    if (lockSecs) this.audit.log("ACCOUNT_LOCKED", { actor: e, actorType, ip, metadata: { attempts: s.fails, lockSeconds: lockSecs } });
    await this.recordIpFailure(ip);
    return lockSecs > 0;
  }

  async recordSuccess(email: string, ip?: string, actorType: "admin" | "customer" = "customer"): Promise<void> {
    try { await this.redis.del(`lockout:${norm(email)}`); } catch { /* ignore */ }
    this.audit.log("LOGIN_SUCCESS", { actor: norm(email), actorType, ip });
  }

  async unlock(email: string, adminId: string, ip?: string): Promise<boolean> {
    try {
      const n = await this.redis.del(`lockout:${norm(email)}`);
      this.audit.log("ACCOUNT_UNLOCKED", { actor: adminId, actorType: "admin", ip, metadata: { email: norm(email), wasLocked: n > 0 } });
      return n > 0;
    } catch { return false; }
  }

  async recordLockedAttempt(email: string, ip?: string) {
    this.audit.log("LOGIN_ATTEMPT_LOCKED", { actor: norm(email), ip });
    await this.recordIpFailure(ip);
  }

  private async recordIpFailure(ip?: string) {
    if (!ip) return;
    try {
      const k = `ipfail:${ip}`;
      const n = await this.redis.incr(k);
      if (n === 1) await this.redis.expire(k, IP_FAIL_WINDOW);
      if (n >= IP_FAIL_LIMIT) {
        const set = await this.redis.set(`ip_block:${ip}`, "1", "EX", IP_BLOCK_TTL, "NX");
        if (set) this.audit.log("IP_BLOCKED", { ip, metadata: { failures: n } });
      }
    } catch { /* fail open */ }
  }

  async blockedRemaining(ip: string): Promise<number | null> {
    try {
      const ttl = await this.redis.ttl(`ip_block:${ip}`);
      return ttl > 0 ? ttl : null;
    } catch { return null; }
  }

  async unblockIp(ip: string): Promise<void> {
    try { await this.redis.del(`ip_block:${ip}`, `ipfail:${ip}`); } catch { /* ignore */ }
  }

  async listLocked() {
    try {
      const keys = await this.redis.keys("lockout:*");
      const out: Array<{ email: string; attempts: number; lockedUntil: string | null }> = [];
      for (const k of keys) {
        const raw = await this.redis.get(k);
        if (!raw) continue;
        const s = JSON.parse(raw) as LockState;
        if (s.lockedUntil > Date.now()) out.push({ email: k.slice("lockout:".length), attempts: s.fails, lockedUntil: new Date(s.lockedUntil).toISOString() });
      }
      return out;
    } catch { return []; }
  }

  async listBlockedIps() {
    try {
      const keys = await this.redis.keys("ip_block:*");
      return Promise.all(keys.map(async (k) => ({ ip: k.slice("ip_block:".length), expiresInSeconds: await this.redis.ttl(k) })));
    } catch { return []; }
  }
}
