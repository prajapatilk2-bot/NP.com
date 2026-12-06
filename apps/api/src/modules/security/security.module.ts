import { Global, Module } from "@nestjs/common";
import { WhatsAppModule } from "../whatsapp/whatsapp.module";
import { AccountLockoutService } from "../../common/security/account-lockout.service";
import { IpSecurityGuard } from "../../common/security/ip-security.guard";
import { RateLimitService } from "../../common/security/rate-limit.service";
import { securityRedisProvider } from "../../common/security/redis.provider";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { TotpService } from "../../common/security/totp.service";
import { Totp2faGuard } from "../../common/security/totp2fa.guard";
import { UserRateLimitGuard } from "../../common/security/user-rate-limit.guard";
import { OwnershipGuard } from "../../common/security/ownership.guard";
import { SecurityController } from "./security.controller";

@Global()
@Module({
  imports: [WhatsAppModule],
  controllers: [SecurityController],
  providers: [securityRedisProvider, OwnershipGuard, SecurityAuditService, RateLimitService, AccountLockoutService, TotpService, IpSecurityGuard, UserRateLimitGuard, Totp2faGuard],
  exports: [securityRedisProvider, OwnershipGuard, SecurityAuditService, RateLimitService, AccountLockoutService, TotpService, IpSecurityGuard, UserRateLimitGuard, Totp2faGuard],
})
export class SecurityModule {}
