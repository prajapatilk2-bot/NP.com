import { Body, Controller, Get, Headers, HttpCode, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { TotpService } from "../../common/security/totp.service";
import { TotpCodeDto } from "../security/dto/security.dto";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { ADMIN_READ } from "../../common/constants/roles";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../common/types/auth-user";
import { AuthService } from "./auth.service";
import { AdminLoginDto, RefreshTokenDto } from "./dto/auth.dto";

@ApiTags("Admin / Auth")
@Controller("admin/auth")
export class AdminAuthController {
  constructor(private readonly auth: AuthService, private readonly totp: TotpService) {}

  @Public()
  @Post("login") @HttpCode(200)
  @ApiDoc("Admin login step 1. Returns { accessToken, refreshToken, user }, or { requiresTotp, tempToken } when 2FA is enabled", { description: "10 attempts / 15 min / IP; progressive account lockout (never revealed)", errors: [400, 401, 403, 429] })
  login(@Body() dto: AdminLoginDto, @Req() req: Request) {
    return this.auth.adminLogin(dto, { ip: req.ip, userAgent: req.get("user-agent") });
  }

  @Public() @Post("totp/verify") @HttpCode(200)
  @ApiDoc("Admin login step 2: Bearer tempToken + { code } → full session (5 attempts / 5 min / admin)", { errors: [400, 401, 429] })
  totpVerify(@Body() dto: TotpCodeDto, @Headers("authorization") authz: string | undefined, @Req() req: Request) {
    const token = authz?.startsWith("Bearer ") ? authz.slice(7) : undefined;
    return this.auth.adminTotpVerify(token, dto.code, { ip: req.ip, userAgent: req.get("user-agent") });
  }

  @ApiBearerAuth() @Roles(...ADMIN_READ) @Get("totp/setup")
  @ApiDoc("Start 2FA setup: { secret, qrCodeDataUrl }. The secret is stored encrypted.", { errors: [400, 401, 403] })
  totpSetup(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.totp.setup(user.id, user.email, req.ip);
  }

  @ApiBearerAuth() @Roles(...ADMIN_READ) @Post("totp/confirm") @HttpCode(200)
  @ApiDoc("Confirm 2FA setup with a code from the authenticator app; returns a fresh 2FA-verified session token", { errors: [400, 401, 403, 429] })
  async totpConfirm(@Body() dto: TotpCodeDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    await this.totp.confirm(user.id, dto.code, req.ip);
    return { enabled: true, ...(await this.auth.adminUpgradeSession(user.id)) };
  }

  @ApiBearerAuth() @Roles(...ADMIN_READ) @Post("totp/disable") @HttpCode(200)
  @ApiDoc("Disable 2FA (needs a valid code). Logged as a CRITICAL 2FA_DISABLED event.", { errors: [400, 401, 403, 429] })
  totpDisable(@Body() dto: TotpCodeDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.totp.disable(user.id, dto.code, req.ip);
  }

  @Public() @RateLimit({ bucket: "admin-refresh", limit: 30, windowMs: 15 * 60 * 1000 })
  @Post("refresh") @HttpCode(200)
  @ApiDoc("Exchange an admin refresh token for a new access + refresh token", { description: "{ accessToken, refreshToken, user }", errors: [400, 401, 429] })
  refresh(@Body() dto: RefreshTokenDto) {
    return this.auth.adminRefresh(dto.refreshToken);
  }

  @ApiBearerAuth() @Roles(...ADMIN_READ) @Get("me")
  @ApiDoc("Current admin", { errors: [401, 403] })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.adminMe(user);
  }
}
