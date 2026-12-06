import { BadRequestException, Injectable, UnauthorizedException } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import { generateSecret, generateSync } from "otplib";
import * as QRCode from "qrcode";
import { EncryptionService } from "../crypto/encryption.service";
import { RateLimitService } from "./rate-limit.service";
import { SecurityAuditService } from "./security-audit.service";
import { timingSafeEqual } from "./timing-safe";

export const totpKey = (adminId: string) => `admin.totp_secret.${adminId}`;

@Injectable()
export class TotpService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly enc: EncryptionService,
    private readonly limiter: RateLimitService,
    private readonly audit: SecurityAuditService,
  ) {}

  /** Generates (and stores, encrypted by the settings extension) a fresh secret. Not enabled until confirmed. */
  async setup(adminId: string, email: string, ip?: string) {
    const admin = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: adminId } });
    if (admin.twoFaEnabled) throw new BadRequestException("2FA is already enabled. Disable it first to set it up again.");
    const secret = generateSecret();
    await this.prisma.settings.upsert({ where: { key: totpKey(adminId) }, create: { key: totpKey(adminId), value: secret }, update: { value: secret } });
    const url = `otpauth://totp/NutroPact:${encodeURIComponent(email)}?secret=${secret}&issuer=NutroPact`;
    const qrCodeDataUrl = await QRCode.toDataURL(url);
    this.audit.log("2FA_SETUP", { actor: adminId, actorType: "admin", ip });
    return { secret, qrCodeDataUrl };
  }

  private async secretOf(adminId: string): Promise<string | null> {
    const row = await this.prisma.settings.findUnique({ where: { key: totpKey(adminId) } });
    return row?.value || null;
  }

  /** Verifies a code with ±1 step window; limited to 5 attempts / 5 min per admin. A wrong code → 401. */
  async verifyCode(adminId: string, code: string, ip?: string): Promise<void> {
    await this.limiter.consume("TOTP_VERIFY", adminId, { ip, actor: adminId });
    const secret = await this.secretOf(adminId);
    const ok = !!secret && /^\d{6}$/.test(code) && this.check(code, secret);
    if (!ok) {
      this.audit.log("TOTP_VERIFY_FAIL", { actor: adminId, actorType: "admin", ip });
      throw new UnauthorizedException("Invalid verification code");
    }
  }

  /** ±1 step (30 s) window; every candidate is compared in constant time. */
  private check(code: string, secret: string): boolean {
    const now = Math.floor(Date.now() / 1000);
    let match = false;
    for (const off of [-30, 0, 30]) {
      if (timingSafeEqual(generateSync({ secret, epoch: now + off }), code)) match = true;
    }
    return match;
  }

  async confirm(adminId: string, code: string, ip?: string) {
    await this.verifyCode(adminId, code, ip);
    await this.prisma.adminUser.update({ where: { id: adminId }, data: { twoFaEnabled: true } });
    return { enabled: true };
  }

  async disable(adminId: string, code: string, ip?: string) {
    await this.verifyCode(adminId, code, ip);
    await this.prisma.$transaction([
      this.prisma.adminUser.update({ where: { id: adminId }, data: { twoFaEnabled: false } }),
      this.prisma.settings.deleteMany({ where: { key: totpKey(adminId) } }),
    ]);
    this.audit.log("2FA_DISABLED", { actor: adminId, actorType: "admin", ip });
    return { enabled: false };
  }
}
