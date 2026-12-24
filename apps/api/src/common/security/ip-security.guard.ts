import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "crypto";
import type { Request } from "express";
import { AccountLockoutService } from "./account-lockout.service";
import { RateLimitService, Tier } from "./rate-limit.service";

const pathOf = (req: Request) => req.path.replace(/^\/api\/v1/, "");

/**
 * First global guard. 1) blocked IPs get 429 on every request, 2) GLOBAL tier (300/min/IP),
 * 3) route-specific IP / email tiers. All responses are the generic 429 (no tier, no limit).
 */
@Injectable()
export class IpSecurityGuard implements CanActivate {
  constructor(private readonly limiter: RateLimitService, private readonly lockout: AccountLockoutService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== "http") return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    const ip = req.ip ?? "unknown";
    const blocked = await this.lockout.blockedRemaining(ip);
    if (blocked) throw this.limiter.tooMany(blocked);
    if (req.method === "OPTIONS") return true;

    await this.limiter.consume("GLOBAL", ip, { ip });

    const p = pathOf(req);
    const email = typeof (req.body as { email?: unknown } | undefined)?.email === "string" ? String((req.body as { email: string }).email).trim().toLowerCase() : null;
    // For the public contact form (proxied by the storefront), trust X-Visitor-IP only if the request
    // carries the shared secret header X-Visitor-IP-Secret set by the storefront. This prevents callers
    // from spoofing X-Visitor-IP to evade per-IP rate limiting. Every other tier uses req.ip.
    const visitorIpHeader = req.headers["x-visitor-ip"];
    const visitorIpSecretHeader = req.headers["x-visitor-ip-secret"];
    const sharedSecret = process.env.X_VISITOR_IP_SECRET ?? "";
    // Constant-time comparison so the shared secret can't be leaked via timing attacks.
    const secretOk =
      sharedSecret.length > 0 &&
      typeof visitorIpSecretHeader === "string" &&
      visitorIpSecretHeader.length === sharedSecret.length &&
      timingSafeEqual(Buffer.from(visitorIpSecretHeader), Buffer.from(sharedSecret));
    const visitorIpTrusted =
      p === "/public/contact" &&
      typeof visitorIpHeader === "string" &&
      secretOk;
    let visitorIp = ip;
    if (visitorIpTrusted) {
      visitorIp = visitorIpHeader.split(",")[0]?.trim() ?? ip;
    }
    const hit = async (tier: Tier, id: string) => this.limiter.consume(tier, id, { ip: visitorIp });
    if (req.method === "POST") {
      if (p === "/auth/login" || p === "/auth/admin/login" || p === "/admin/auth/login") await hit("AUTH_LOGIN_IP", ip);
      else if (p === "/auth/send-otp" || p === "/auth/verify-otp") await hit("AUTH_OTP", ip);
      else if (p === "/auth/register") await hit("REGISTRATION", ip);
      else if (p === "/public/contact") await hit("CONTACT", visitorIp);
      else if (p === "/auth/forgot-password" || p === "/auth/reset-password") await hit("PASSWORD_RESET", email ?? ip);
    } else if (req.method === "GET" && p.startsWith("/feeds/")) {
      await hit("API_FEEDS", ip);
    }
    return true;
  }
}
