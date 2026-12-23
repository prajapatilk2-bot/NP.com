import { TriggerService } from "../automation/trigger.service";
import { IdentityService } from "../analytics/identity.service";
import { BadRequestException, ForbiddenException, Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { AdminRole as AdminRoleT, Prisma, PrismaClient } from "@nutropact/database";
import * as bcrypt from "bcryptjs";
import { AccountLockoutService } from "../../common/security/account-lockout.service";
import { prehash } from "../../common/security/password-policy";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { TotpService } from "../../common/security/totp.service";
import { hmacSha256, randomToken, sha256 } from "../../common/utils/crypto.util";
import { toJson } from "../../common/utils/json.util";
import type { AuthUser, JwtPayload } from "../../common/types/auth-user";
import { SettingsService } from "../settings/settings.service";
import { validateAnswers } from "../settings/signup-schema";
import { maskPhone, pendingOf, VerificationService } from "./verification.service";
import type { AdminLoginDto, ForgotPasswordDto, LoginDto, RegisterDto, ResetPasswordDto } from "./dto/auth.dto";

export const BCRYPT_ROUNDS = 12;
const INVALID_CREDENTIALS = "Invalid credentials.";
export const ADMIN_ACCESS_TTL_SECONDS = 10 * 60; // admin access token: 10 minutes
export const ADMIN_REFRESH_TTL_SECONDS = 8 * 3600; // admin refresh token: 8 hours
const TOTP_PENDING_TTL_SECONDS = 5 * 60;
const RESET_TTL_MS = 60 * 60 * 1000;
// Compared against when the account does not exist so response time doesn't reveal it.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", BCRYPT_ROUNDS);

export const CUSTOMER_PUBLIC_SELECT = {
  id: true, email: true, phone: true, firstName: true, lastName: true,
  isEmailVerified: true, isPhoneVerified: true, marketingConsent: true, createdAt: true,
} satisfies Prisma.CustomerSelect;

export interface ClientContext {
  ip?: string;
  userAgent?: string;
  /** X-Anonymous-ID header (only sent by the storefront once the visitor consented to analytics). */
  anonymousId?: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly jwt: JwtService,
    private readonly identity: IdentityService,
    private readonly config: ConfigService,
    private readonly automation: TriggerService,
    private readonly lockout: AccountLockoutService,
    private readonly audit: SecurityAuditService,
    private readonly totp: TotpService,
    private readonly settings: SettingsService,
    private readonly verification: VerificationService,
  ) {}

  // ── customer ────────────────────────────────────────────────────────────

  async register(dto: RegisterDto, ctx: ClientContext) {
    const [first, ...rest] = (dto.name ?? "").trim().split(/\s+/);
    const firstName = dto.firstName ?? first;
    const lastName = dto.firstName !== undefined ? (dto.lastName ?? "") : rest.join(" ");
    const cfg = await this.settings.getSignupConfig();
    // Admin-designed extra fields: unknown ids are dropped, required/typed rules enforced against the LIVE form.
    const answers = validateAnswers(cfg.schema, dto.customFields);
    if (!answers.ok) throw new BadRequestException({ message: Object.values(answers.errors).join("; "), code: "CUSTOM_FIELDS_INVALID", fields: answers.errors });
    if (cfg.emailVerifyRequired && !(await this.verification.emailTransportReady())) {
      this.logger.error("Email verification is required but no SMTP transport is configured (Settings → Email): registration refused");
      throw new ServiceUnavailableException("Sign-up is temporarily unavailable. Please try again later.");
    }
    const pending = { email: cfg.emailVerifyRequired, phone: cfg.phoneOtpRequired };
    const needsVerification = pending.email || pending.phone;
    const passwordHash = await bcrypt.hash(prehash(dto.password), BCRYPT_ROUNDS);
    const metadata = { ...(Object.keys(answers.values).length ? { customFields: answers.values } : {}), ...(needsVerification ? { pendingVerification: pending } : {}) };
    // Extract dateOfBirth from customFields if present (ISO string)
    const dobRaw = dto.customFields?.["dateOfBirth"];
    const dateOfBirth = typeof dobRaw === "string" && dobRaw ? new Date(dobRaw) : null;
    // Unique violations on email/phone surface as 409 through the Prisma filter.
    // NutroPact Cash referral: remember who referred them (rewards are paid later, after their first delivered order).
    const referrer = dto.referralCode ? await this.prisma.customer.findUnique({ where: { referralCode: dto.referralCode.toUpperCase() }, select: { id: true } }) : null;
    const customer = await this.prisma.customer.create({
      data: { ...(referrer ? { referredById: referrer.id } : {}), email: dto.email, phone: dto.phone, firstName: firstName || "Customer", lastName, passwordHash, marketingConsent: dto.marketingConsent === true, whatsappConsent: dto.whatsappConsent === true, metadata: toJson(metadata), ...(dateOfBirth ? { dateOfBirth } : {}) },
      select: CUSTOMER_PUBLIC_SELECT,
    });
    this.identity.linkInBackground(ctx.anonymousId, customer.id, "register");
    if (needsVerification) {
      // No session until verified. Email first; the phone OTP is sent once the email is confirmed (or straight away when only the phone is required).
      if (pending.email) await this.verification.sendEmail(customer, true);
      else await this.verification.sendOtp(customer, true);
      return { status: (pending.email ? "PENDING_EMAIL_VERIFICATION" : "PENDING_PHONE_VERIFICATION") as "PENDING_EMAIL_VERIFICATION" | "PENDING_PHONE_VERIFICATION", email: customer.email, phone: maskPhone(customer.phone), phoneVerificationRequired: pending.phone };
    }
    const tokens = await this.issueTokens({ id: customer.id, email: customer.email }, ctx);
    this.automation.fireCustomerRegistered(customer.id);
    return { ...tokens, user: customer };
  }

  async login(dto: LoginDto, ctx: ClientContext) {
    if (!dto.email && !dto.phone) throw new BadRequestException("Either email or phone is required");
    const identifier = (dto.email ?? dto.phone) as string;
    const locked = await this.lockout.isLocked(identifier);
    const customer = await this.prisma.customer.findFirst({
      where: dto.email ? { email: dto.email } : { phone: dto.phone },
    });
    // Always run bcrypt (also for locked / unknown accounts) so timing doesn't reveal either.
    const ok = await bcrypt.compare(prehash(dto.password), customer?.passwordHash ?? DUMMY_HASH);
    if (locked) {
      await this.lockout.recordLockedAttempt(identifier, ctx.ip);
      throw new UnauthorizedException(INVALID_CREDENTIALS); // never reveal the lock
    }
    if (!customer || !ok) {
      await this.lockout.recordFailure(identifier, ctx.ip, "customer");
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    if (!customer.isActive) throw new ForbiddenException("Account is disabled");
    // Accounts created while verification was required stay locked out until verified (older accounts are unaffected).
    const pending = pendingOf(customer.metadata);
    if (pending.email) throw new ForbiddenException({ message: "Please verify your email address to log in.", code: "EMAIL_NOT_VERIFIED", email: customer.email });
    if (pending.phone) throw new ForbiddenException({ message: "Please verify your phone number to log in.", code: "PHONE_NOT_VERIFIED", email: customer.email });
    await this.lockout.recordSuccess(identifier, ctx.ip, "customer");
    const tokens = await this.issueTokens({ id: customer.id, email: customer.email }, ctx);
    this.identity.linkInBackground(ctx.anonymousId, customer.id, "login");
    const user = await this.prisma.customer.findUniqueOrThrow({ where: { id: customer.id }, select: CUSTOMER_PUBLIC_SELECT });
    return { ...tokens, user };
  }

  /** Rotating refresh: the presented token is consumed and a new pair is issued. */
  async refresh(refreshToken: string, ctx: ClientContext) {
    const hash = this.hashRefresh(refreshToken);
    const session = await this.prisma.customerSession.findUnique({ where: { token: hash }, include: { customer: true } });
    if (!session || session.expiresAt <= new Date() || !session.customer.isActive) {
      if (session) await this.prisma.customerSession.deleteMany({ where: { id: session.id } });
      throw new UnauthorizedException("Invalid or expired refresh token");
    }
    // deleteMany count makes concurrent reuse of the same token fail for all but one caller.
    const consumed = await this.prisma.customerSession.deleteMany({ where: { id: session.id } });
    if (consumed.count === 0) throw new UnauthorizedException("Invalid or expired refresh token");
    return this.issueTokens({ id: session.customer.id, email: session.customer.email }, ctx);
  }

  async logout(refreshToken: string) {
    await this.prisma.customerSession.deleteMany({ where: { token: this.hashRefresh(refreshToken) } });
    return { success: true };
  }

  async me(user: AuthUser) {
    if (user.type !== "customer") throw new ForbiddenException("Customer account required");
    return this.prisma.customer.findUniqueOrThrow({ where: { id: user.id }, select: CUSTOMER_PUBLIC_SELECT });
  }

  /** Always answers identically so it can't be used to discover registered emails. */
  async forgotPassword(dto: ForgotPasswordDto) {
    const generic = { message: "If an account exists for that email, a reset link has been sent." };
    try {
      const customer = await this.prisma.customer.findUnique({ where: { email: dto.email } });
      if (!customer || !customer.isActive) return generic;
      const token = randomToken(32);
      const meta = (customer.metadata ?? {}) as Record<string, unknown>;
      await this.prisma.customer.update({
        where: { id: customer.id },
        data: { metadata: toJson({ ...meta, passwordReset: { tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS).toISOString() } }) },
      });
      this.dispatchResetEmail(customer.email, token);
    } catch (e) {
      this.logger.error(`forgot-password failed: ${(e as Error).message}`); // never surface to caller
    }
    return generic;
  }

  async resetPassword(dto: ResetPasswordDto) {
    const customer = await this.prisma.customer.findFirst({
      where: { metadata: { path: ["passwordReset", "tokenHash"], equals: sha256(dto.token) } },
    });
    const meta = (customer?.metadata ?? {}) as { passwordReset?: { expiresAt?: string } } & Record<string, unknown>;
    const expires = meta.passwordReset?.expiresAt ? new Date(meta.passwordReset.expiresAt) : null;
    if (!customer || !expires || expires <= new Date()) throw new BadRequestException("Reset token is invalid or has expired");

    const { passwordReset: _used, ...remaining } = meta;
    const passwordHash = await bcrypt.hash(prehash(dto.newPassword), BCRYPT_ROUNDS);
    await this.prisma.$transaction([
      this.prisma.customer.update({ where: { id: customer.id }, data: { passwordHash, metadata: toJson(remaining) } }),
      this.prisma.customerSession.deleteMany({ where: { customerId: customer.id } }), // force re-login everywhere
    ]);
    this.audit.log("PASSWORD_CHANGED", { actor: customer.id, actorType: "customer", metadata: { via: "reset" } });
    return { message: "Password updated. Please sign in with your new password." };
  }

  // ── admin ───────────────────────────────────────────────────────────────

  async adminLogin(dto: AdminLoginDto, ctx: ClientContext = {}) {
    const locked = await this.lockout.isLocked(dto.email);
    const admin = await this.prisma.adminUser.findUnique({ where: { email: dto.email } });
    const ok = await bcrypt.compare(prehash(dto.password), admin?.passwordHash ?? DUMMY_HASH);
    if (locked) {
      await this.lockout.recordLockedAttempt(dto.email, ctx.ip);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    if (!admin || !ok) {
      await this.lockout.recordFailure(dto.email, ctx.ip, "admin");
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    if (!admin.isActive) throw new ForbiddenException("Account is disabled");
    await this.lockout.recordSuccess(dto.email, ctx.ip, "admin");
    // 2FA enabled → step 1 only returns a short-lived temp token; the real session starts after POST /admin/auth/totp/verify.
    if (admin.twoFaEnabled) {
      const tempToken = this.jwt.sign({ sub: admin.id, scope: "totp_pending", type: "admin" }, { secret: this.config.getOrThrow<string>("jwt.accessSecret"), expiresIn: TOTP_PENDING_TTL_SECONDS, algorithm: "HS256" });
      return { requiresTotp: true as const, tempToken };
    }
    return this.adminSession(admin, false, true);
  }

  /** Step 2 of a 2FA login: temp token (Bearer) + 6-digit code → full session with mfa=true. */
  async adminTotpVerify(tempToken: string | undefined, code: string, ctx: ClientContext = {}) {
    let sub: string;
    try {
      const p = this.jwt.verify<{ sub: string; scope?: string }>(tempToken ?? "", { secret: this.config.getOrThrow<string>("jwt.accessSecret"), algorithms: ["HS256"] });
      if (p.scope !== "totp_pending") throw new Error("wrong scope");
      sub = p.sub;
    } catch {
      this.audit.log("INVALID_TOKEN", { ip: ctx.ip, metadata: { where: "totp/verify" } });
      throw new UnauthorizedException("Invalid or expired token");
    }
    const admin = await this.prisma.adminUser.findUnique({ where: { id: sub } });
    if (!admin || !admin.isActive || !admin.twoFaEnabled) throw new UnauthorizedException("Invalid or expired token");
    await this.totp.verifyCode(admin.id, code, ctx.ip); // wrong code → 401 + brute-force counter
    return this.adminSession(admin, true, false);
  }

  /** New access token flagged mfa=true — used after 2FA setup is confirmed so the current session can use sensitive actions. */
  async adminUpgradeSession(adminId: string) {
    const admin = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: adminId } });
    return this.adminSession(admin, true, false);
  }

  private async adminSession(admin: { id: string; email: string; role: AdminRoleT; firstName: string; lastName: string; lastLoginAt: Date | null; twoFaEnabled: boolean }, mfa: boolean, first: boolean) {
    const firstLogin = admin.lastLoginAt === null;
    await this.prisma.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
    void first;
    return {
      accessToken: this.signAdminAccess(admin, mfa),
      refreshToken: this.signAdminRefresh(admin.id, mfa),
      user: { ...this.publicAdmin(admin), firstLogin },
    };
  }

  /**
   * Admin refresh tokens are stateless signed JWTs (8 hours, signed with the refresh secret). Role and active flag are
   * re-read from the database on every refresh, so demotion/disable takes effect at the next refresh. The `mfa` claim is
   * carried over so a refresh never upgrades (or silently drops) the 2FA state of a session.
   * TODO(Phase 2): store/rotate/revoke admin sessions like customer sessions (needs a schema change).
   */
  async adminRefresh(refreshToken: string) {
    let sub: string;
    let mfa = false;
    try {
      const p = this.jwt.verify<{ sub: string; type: string; mfa?: boolean }>(refreshToken, { secret: this.config.getOrThrow<string>("jwt.refreshSecret"), algorithms: ["HS256"] });
      if (p.type !== "admin-refresh") throw new Error("wrong token type");
      sub = p.sub;
      mfa = p.mfa === true;
    } catch {
      this.audit.log("INVALID_TOKEN", { metadata: { where: "admin/refresh" } });
      throw new UnauthorizedException("Invalid or expired refresh token");
    }
    const admin = await this.prisma.adminUser.findUnique({ where: { id: sub } });
    if (!admin || !admin.isActive) throw new UnauthorizedException("Invalid or expired refresh token");
    if (mfa && !admin.twoFaEnabled) mfa = false;
    return { accessToken: this.signAdminAccess(admin, mfa), refreshToken: this.signAdminRefresh(admin.id, mfa), user: this.publicAdmin(admin) };
  }

  private signAdminAccess(admin: { id: string; email: string; role: AdminRoleT }, mfa: boolean): string {
    return this.jwt.sign({ sub: admin.id, email: admin.email, type: "admin", role: admin.role, ...(mfa ? { mfa: true } : {}) } satisfies JwtPayload, {
      secret: this.config.getOrThrow<string>("jwt.accessSecret"), expiresIn: ADMIN_ACCESS_TTL_SECONDS, algorithm: "HS256",
    });
  }

  private signAdminRefresh(adminId: string, mfa = false): string {
    return this.jwt.sign({ sub: adminId, type: "admin-refresh", ...(mfa ? { mfa: true } : {}) }, { secret: this.config.getOrThrow<string>("jwt.refreshSecret"), expiresIn: ADMIN_REFRESH_TTL_SECONDS, algorithm: "HS256" });
  }

  async adminMe(user: AuthUser) {
    if (user.type !== "admin") throw new ForbiddenException("Admin access required");
    return this.publicAdmin(await this.prisma.adminUser.findUniqueOrThrow({ where: { id: user.id } }));
  }

  private publicAdmin(a: { id: string; email: string; firstName: string; lastName: string; role: string; lastLoginAt: Date | null; twoFaEnabled: boolean }) {
    return { id: a.id, email: a.email, firstName: a.firstName, lastName: a.lastName, role: a.role, lastLoginAt: a.lastLoginAt, twoFaEnabled: a.twoFaEnabled };
  }

  // ── tokens ──────────────────────────────────────────────────────────────

  private signAccess(payload: JwtPayload): string {
    return this.jwt.sign(payload, {
      secret: this.config.getOrThrow<string>("jwt.accessSecret"),
      expiresIn: this.config.getOrThrow<number>("jwt.accessTtlSeconds"),
      algorithm: "HS256",
    });
  }

  private hashRefresh(token: string): string {
    return hmacSha256(this.config.getOrThrow<string>("jwt.refreshSecret"), token);
  }

  private async issueTokens(customer: { id: string; email: string }, ctx: ClientContext) {
    const refreshToken = randomToken(48);
    const days = this.config.getOrThrow<number>("jwt.refreshTtlDays");
    await this.prisma.customerSession.create({
      data: {
        customerId: customer.id,
        token: this.hashRefresh(refreshToken), // only the HMAC is stored
        expiresAt: new Date(Date.now() + days * 86_400_000),
        ipAddress: ctx.ip,
        userAgent: ctx.userAgent?.slice(0, 500),
      },
    });
    return { accessToken: this.signAccess({ sub: customer.id, email: customer.email, type: "customer" }), refreshToken };
  }

  /** TODO(SMTP): no mailer is wired yet. In dev the link is printed; in production nothing is sent. */
  private dispatchResetEmail(email: string, token: string) {
    const url = `${this.config.get<string[]>("app.frontendUrls")?.[0] ?? ""}/account/reset-password?token=${token}`;
    if (this.config.get<boolean>("app.isProduction")) {
      this.logger.warn(`Password reset requested for ${email} but no email transport is configured (TODO).`);
      return;
    }
    this.logger.log(`[DEV] Password reset link for ${email}: ${url}`);
  }
}
