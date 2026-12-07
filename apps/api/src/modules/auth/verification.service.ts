import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "@nutropact/database";
import { timingSafeEqual, randomInt } from "node:crypto";
import { CacheService } from "../../common/cache/cache.service";
import { MailService } from "../../common/mail/mail.service";
import { randomToken, sha256 } from "../../common/utils/crypto.util";
import { toJson } from "../../common/utils/json.util";
import { SmsService } from "../sms/sms.service";
import { TriggerService } from "../automation/trigger.service";

export type PendingVerification = { email?: boolean; phone?: boolean };
const EMAIL_TTL = 24 * 3600, OTP_TTL = 10 * 60, RESEND_COOLDOWN = 60, MAX_OTP_ATTEMPTS = 5;
const GENERIC_BAD_CODE = "That code is invalid or has expired.";

export const pendingOf = (metadata: unknown): PendingVerification => {
  const p = (metadata as { pendingVerification?: PendingVerification } | null)?.pendingVerification;
  return { email: p?.email === true, phone: p?.phone === true };
};
export const maskPhone = (p: string | null | undefined) => (p ? `${p.slice(0, Math.min(3, p.length - 4))}${"•".repeat(Math.max(0, p.length - 7))}${p.slice(-4)}` : "");

/** Email-link and phone-OTP verification for customers who registered while the signup rules required it. Tokens/codes live in Redis, hashed. */
@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);

  constructor(private readonly prisma: PrismaClient, private readonly cache: CacheService, private readonly mail: MailService, private readonly sms: SmsService, private readonly config: ConfigService, private readonly automation: TriggerService) {}

  private get isProd() { return this.config.get<boolean>("app.isProduction") === true; }
  private frontend() { return (this.config.get<string[]>("app.frontendUrls")?.[0] ?? "").replace(/\/$/, ""); }

  /** Can an email be delivered right now? (Dev without SMTP logs the link instead.) */
  async emailTransportReady() { return !this.isProd || (await this.mail.isConfigured()); }

  async sendEmail(customer: { id: string; email: string; firstName: string }, force = false): Promise<boolean> {
    if (!force && !(await this.cache.setIfAbsent(`verify:cd:email:${customer.id}`, RESEND_COOLDOWN))) return false;
    const token = randomToken(32);
    await this.cache.setJson(`verify:email:${sha256(token)}`, { customerId: customer.id }, EMAIL_TTL);
    const url = `${this.frontend()}/account/verify-email?token=${token}`;
    const r = await this.mail.send(customer.email, "Verify your email address",
      `Hi ${customer.firstName},\n\nPlease confirm your email address to finish creating your account:\n${url}\n\nThis link is valid for 24 hours. If you didn't sign up, you can ignore this email.`,
      `<p>Hi ${esc(customer.firstName)},</p><p>Please confirm your email address to finish creating your account:</p><p><a href="${url}">Verify my email</a></p><p style="color:#666">This link is valid for 24 hours. If you didn't sign up, you can ignore this email.</p>`);
    if (!r.ok) {
      if (!this.isProd) this.logger.log(`[DEV] Email verification link for ${customer.email}: ${url}`);
      else this.logger.warn(`verification email to customer ${customer.id} not sent (${r.reason})`);
    }
    return true;
  }

  async sendOtp(customer: { id: string; phone: string | null }, force = false): Promise<boolean> {
    if (!customer.phone) return false;
    if (!force && !(await this.cache.setIfAbsent(`verify:cd:phone:${customer.id}`, RESEND_COOLDOWN))) return false;
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await this.cache.setJson(`verify:otp:${customer.id}`, { hash: sha256(`${customer.id}:${code}`), attempts: 0 }, OTP_TTL);
    const r = await this.sms.sendOtp(customer.phone, code);
    if (!r.ok) {
      if (!this.isProd) this.logger.log(`[DEV] Phone OTP for ${customer.phone}: ${code}`);
      else this.logger.warn(`verification OTP for customer ${customer.id} not delivered: ${r.error ?? "no channel"}`);
    }
    return true;
  }

  /** Consumes an email token. Returns the next step. */
  async verifyEmail(token: string) {
    const key = `verify:email:${sha256(token)}`;
    const found = await this.cache.getJson<{ customerId: string }>(key);
    if (!found) throw new BadRequestException("This verification link is invalid or has expired.");
    await this.cache.del(key);
    const customer = await this.prisma.customer.findUnique({ where: { id: found.customerId } });
    if (!customer) throw new BadRequestException("This verification link is invalid or has expired.");
    const pending = pendingOf(customer.metadata);
    const next: PendingVerification = { email: false, phone: pending.phone };
    await this.save(customer.id, customer.metadata, next, { isEmailVerified: true });
    if (next.phone) {
      await this.sendOtp(customer, true);
      return { status: "PENDING_PHONE_VERIFICATION" as const, email: customer.email, phone: maskPhone(customer.phone) };
    }
    this.automation.fireCustomerRegistered(customer.id);
    return { status: "VERIFIED" as const };
  }

  /** Checks a phone OTP (email must already be verified when both are required). */
  async verifyPhone(email: string, code: string) {
    const customer = await this.prisma.customer.findUnique({ where: { email } });
    const pending = customer ? pendingOf(customer.metadata) : null;
    if (!customer || !pending?.phone) throw new BadRequestException(GENERIC_BAD_CODE);
    if (pending.email) throw new BadRequestException("Verify your email address first.");
    const key = `verify:otp:${customer.id}`;
    const rec = await this.cache.getJson<{ hash: string; attempts: number }>(key);
    if (!rec) throw new BadRequestException(GENERIC_BAD_CODE);
    const good = timingSafeEqual(Buffer.from(rec.hash), Buffer.from(sha256(`${customer.id}:${code}`)));
    if (!good) {
      if (rec.attempts + 1 >= MAX_OTP_ATTEMPTS) { await this.cache.del(key); throw new BadRequestException("Too many wrong attempts. Request a new code."); }
      await this.cache.setJson(key, { ...rec, attempts: rec.attempts + 1 }, OTP_TTL);
      throw new BadRequestException(GENERIC_BAD_CODE);
    }
    await this.cache.del(key);
    await this.save(customer.id, customer.metadata, { email: false, phone: false }, { isPhoneVerified: true });
    this.automation.fireCustomerRegistered(customer.id);
    return { status: "VERIFIED" as const };
  }

  /** Always answers the same (no account discovery). */
  async resend(email: string, channel: "email" | "phone") {
    const generic = { message: "If that account is awaiting verification, a new message has been sent." };
    const customer = await this.prisma.customer.findUnique({ where: { email } });
    if (!customer) return generic;
    const pending = pendingOf(customer.metadata);
    if (channel === "email" && pending.email) await this.sendEmail(customer);
    else if (channel === "phone" && pending.phone && !pending.email) await this.sendOtp(customer);
    return generic;
  }

  private async save(id: string, metadata: unknown, pending: PendingVerification, flags: { isEmailVerified?: true; isPhoneVerified?: true }) {
    const meta = { ...((metadata as Record<string, unknown> | null) ?? {}) };
    if (pending.email || pending.phone) meta.pendingVerification = pending; else delete meta.pendingVerification;
    await this.prisma.customer.update({ where: { id }, data: { ...flags, metadata: toJson(meta) } });
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
