import { Body, Controller, Get, Header, Patch, Query, Req, UseGuards } from "@nestjs/common";
import { Totp2faGuard } from "../../common/security/totp2fa.guard";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ADMIN_ONLY } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import type { AuthUser } from "../../common/types/auth-user";
import { AuditLogQueryDto } from "./dto/settings.dto";
import { SettingsService } from "./settings.service";

@ApiTags("Admin / Settings")
@ApiBearerAuth()
@Roles(...ADMIN_ONLY)
@Controller("admin")
export class AdminSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get("settings")
  @ApiDoc("All store settings as { key: value }. Razorpay secrets are masked.", { errors: [401, 403] })
  get() {
    return this.settings.getAll();
  }

  @Patch("settings") @UseGuards(Totp2faGuard)
  @ApiDoc("Upsert settings from { key: value } pairs (known keys only). A masked secret is left unchanged.", { errors: [400, 401, 403] })
  update(@Body() body: Record<string, unknown>, @CurrentUser() admin: AuthUser, @Req() req: Request) {
    return this.settings.update(body ?? {}, admin.id, req.ip);
  }

  @Get("audit-logs")
  @ApiDoc("Paginated audit log (newest first)", { errors: [400, 401, 403] })
  auditLogs(@Query() q: AuditLogQueryDto) {
    return this.settings.auditLogs(q);
  }

  @Get("audit-logs/filters")
  @ApiDoc("Admin users and entity names for the audit-log filters", { errors: [401, 403] })
  auditFilters() {
    return this.settings.auditFilters();
  }
}

@ApiTags("Settings")
@Controller("public/settings")
export class PublicSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Public() @Get() @Header("Cache-Control", "public, max-age=60")
  @ApiDoc("Non-secret storefront settings (store info, branding, social, analytics ids, checkout switches, signup form). Never includes credentials, email or payment settings.", { errors: [429] })
  get() { return this.settings.getPublic(); }

  @Public() @Get("signup") @Header("Cache-Control", "public, max-age=60")
  @ApiDoc("Registration form configuration: { schema, emailVerifyRequired, phoneOtpRequired }", { errors: [429] })
  signup() { return this.settings.getSignupConfig(); }
}
