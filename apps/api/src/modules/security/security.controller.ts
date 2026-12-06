import { Body, Controller, Get, HttpCode, Post, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Prisma, PrismaClient } from "@nutropact/database";
import type { Request } from "express";
import { ADMIN_ONLY, ADMIN_READ } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { AccountLockoutService } from "../../common/security/account-lockout.service";
import { Require2fa, Totp2faGuard } from "../../common/security/totp2fa.guard";
import type { AuthUser } from "../../common/types/auth-user";
import { AuditLogQuery, DashboardQuery, UnblockIpDto, UnlockAccountDto } from "./dto/security.dto";

@ApiTags("Admin / Security")
@ApiBearerAuth()
@Controller("admin/security")
export class SecurityController {
  constructor(private readonly prisma: PrismaClient, private readonly lockout: AccountLockoutService) {}

  @Roles(...ADMIN_READ) @Get("audit-log")
  @ApiDoc("Security audit log — paginated, filter by event / severity / actor / date", { errors: [400, 401, 403] })
  async auditLog(@Query() q: AuditLogQuery) {
    const where: Prisma.SecurityAuditLogWhereInput = {
      ...(q.event ? { event: q.event } : {}), ...(q.severity ? { severity: q.severity } : {}),
      ...(q.actor ? { actor: { contains: q.actor, mode: "insensitive" } } : {}),
      ...(q.dateFrom || q.dateTo ? { createdAt: { ...(q.dateFrom ? { gte: q.dateFrom } : {}), ...(q.dateTo ? { lte: q.dateTo } : {}) } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.securityAuditLog.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" } }),
      this.prisma.securityAuditLog.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  @Roles(...ADMIN_READ) @Get("dashboard")
  @ApiDoc("Security overview: 2FA status, last 20 events, locked accounts, blocked IPs, CRITICAL count (24h)", { errors: [401, 403] })
  async dashboard(@Query() q: DashboardQuery, @CurrentUser() user: AuthUser) {
    const since = new Date(Date.now() - 24 * 3_600_000);
    const [admin, recent, critical24h, locked, blockedIps] = await Promise.all([
      this.prisma.adminUser.findUniqueOrThrow({ where: { id: user.id }, select: { twoFaEnabled: true } }),
      this.prisma.securityAuditLog.findMany({ where: q.severity ? { severity: q.severity } : {}, orderBy: { createdAt: "desc" }, take: 20 }),
      this.prisma.securityAuditLog.count({ where: { severity: "CRITICAL", createdAt: { gte: since } } }),
      this.lockout.listLocked(),
      this.lockout.listBlockedIps(),
    ]);
    return { twoFaEnabled: admin.twoFaEnabled, recent, critical24h, lockedAccounts: locked, blockedIps };
  }

  @Roles(...ADMIN_READ) @Get("critical-count")
  @ApiDoc("CRITICAL security events in the last 24 hours (sidebar badge)", { errors: [401, 403] })
  async criticalCount() {
    return { count: await this.prisma.securityAuditLog.count({ where: { severity: "CRITICAL", createdAt: { gte: new Date(Date.now() - 24 * 3_600_000) } } }) };
  }

  @Roles(...ADMIN_ONLY) @UseGuards(Totp2faGuard) @Require2fa({ strict: true })
  @Post("unlock-account") @HttpCode(200)
  @ApiDoc("Unlock a locked account (requires an admin session that passed 2FA)", { errors: [400, 401, 403] })
  async unlock(@Body() dto: UnlockAccountDto, @CurrentUser() admin: AuthUser, @Req() req: Request) {
    const wasLocked = await this.lockout.unlock(dto.email, admin.id, req.ip);
    return { unlocked: true, wasLocked };
  }

  @Roles(...ADMIN_ONLY) @UseGuards(Totp2faGuard) @Require2fa({ strict: true })
  @Post("unblock-ip") @HttpCode(200)
  @ApiDoc("Remove an IP block (requires an admin session that passed 2FA)", { errors: [400, 401, 403] })
  async unblock(@Body() dto: UnblockIpDto, @CurrentUser() admin: AuthUser, @Req() req: Request) {
    await this.lockout.unblockIp(dto.ip);
    void admin; void req;
    return { unblocked: true };
  }
}
