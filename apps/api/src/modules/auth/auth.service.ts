import { TriggerService } from "../automation/trigger.service";
import { IdentityService } from "../analytics/identity.service";
import { BadRequestException, ForbiddenException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Prisma, PrismaClient } from "@nutropact/database";
import * as bcrypt from "bcryptjs";
import { hmacSha256, randomToken, sha256 } from "../../common/utils/crypto.util";
import { toJson } from "../../common/utils/json.util";
import type { AuthUser, JwtPayload } from "../../common/types/auth-user";
import type { AdminLoginDto, ForgotPasswordDto, LoginDto, RegisterDto, ResetPasswordDto } from "./dto/auth.dto";

export const BCRYPT_ROUNDS = 12;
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
  ) {}

  // ── customer ────────────────────────────────────────────────────────────

  async register(dto: RegisterDto, ctx: ClientContext) {
    const [first, ...rest] = (dto.name ?? "").trim().split(/\s+/);
    const firstName = dto.firstName ?? first;
    const lastName = dto.firstName !== undefined ? (dto.lastName ?? "") : rest.join(" ");
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    // Unique violations on email/phone surface as 409 through the Prisma filter.
    const customer = await this.prisma.customer.create({
      data: { email: dto.email, phone: dto.phone, firstName: firstName || "Customer", lastName, passwordHash, marketingConsent: dto.marketingConsent === true, whatsappConsent: dto.whatsappConsent === true },
      select: CUSTOMER_PUBLIC_SELECT,
    });
    const tokens = await this.issueTokens({ id: customer.id, email: customer.email }, ctx);
    this.identity.linkInBackground(ctx.anonymousId, customer.id, "register");
    this.automation.fireCustomerRegistered(customer.id);
    return { ...tokens, user: customer };
  }

  async login(dto: LoginDto, ctx: ClientContext) {
    if (!dto.email && !dto.phone) throw new BadRequestException("Either email or phone is required");
    const customer = await this.prisma.customer.findFirst({
      where: dto.email ? { email: dto.email } : { phone: dto.phone },
    });
    const ok = await bcrypt.compare(dto.password, customer?.passwordHash ?? DUMMY_HASH);
    if (!customer || !ok) throw new UnauthorizedException("Invalid credentials");
    if (!customer.isActive) throw new ForbiddenException("Account is disabled");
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
    const passwordHash = await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS);
    await this.prisma.$transaction([
      this.prisma.customer.update({ where: { id: customer.id }, data: { passwordHash, metadata: toJson(remaining) } }),
      this.prisma.customerSession.deleteMany({ where: { customerId: customer.id } }), // force re-login everywhere
    ]);
    return { message: "Password updated. Please sign in with your new password." };
  }

  // ── admin ───────────────────────────────────────────────────────────────

  async adminLogin(dto: AdminLoginDto) {
    const admin = await this.prisma.adminUser.findUnique({ where: { email: dto.email } });
    const ok = await bcrypt.compare(dto.password, admin?.passwordHash ?? DUMMY_HASH);
    if (!admin || !ok) throw new UnauthorizedException("Invalid credentials");
    if (!admin.isActive) throw new ForbiddenException("Account is disabled");
    // TODO(Phase 2): enforce TOTP when admin.twoFaEnabled (schema supports it; flow not built yet).
    await this.prisma.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
    const accessToken = this.signAccess({ sub: admin.id, email: admin.email, type: "admin", role: admin.role });
    return { accessToken, refreshToken: this.signAdminRefresh(admin.id), user: this.publicAdmin(admin) };
  }

  /**
   * Admin refresh tokens are stateless signed JWTs (7 days, signed with the refresh secret). Role and active flag are
   * re-read from the database on every refresh, so demotion/disable takes effect at the next refresh.
   * TODO(Phase 2): store/rotate/revoke admin sessions like customer sessions (needs a schema change).
   */
  async adminRefresh(refreshToken: string) {
    let sub: string;
    try {
      const p = this.jwt.verify<{ sub: string; type: string }>(refreshToken, { secret: this.config.getOrThrow<string>("jwt.refreshSecret"), algorithms: ["HS256"] });
      if (p.type !== "admin-refresh") throw new Error("wrong token type");
      sub = p.sub;
    } catch {
      throw new UnauthorizedException("Invalid or expired refresh token");
    }
    const admin = await this.prisma.adminUser.findUnique({ where: { id: sub } });
    if (!admin || !admin.isActive) throw new UnauthorizedException("Invalid or expired refresh token");
    return {
      accessToken: this.signAccess({ sub: admin.id, email: admin.email, type: "admin", role: admin.role }),
      refreshToken: this.signAdminRefresh(admin.id),
      user: this.publicAdmin(admin),
    };
  }

  private signAdminRefresh(adminId: string): string {
    return this.jwt.sign({ sub: adminId, type: "admin-refresh" }, { secret: this.config.getOrThrow<string>("jwt.refreshSecret"), expiresIn: 7 * 86_400, algorithm: "HS256" });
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
