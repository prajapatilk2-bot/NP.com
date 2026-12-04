import { Body, Controller, Get, HttpCode, Post } from "@nestjs/common";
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
  constructor(private readonly auth: AuthService) {}

  @Public() @RateLimit({ bucket: "admin-login", limit: 5, windowMs: 15 * 60 * 1000 })
  @Post("login") @HttpCode(200)
  @ApiDoc("Admin login; JWT carries a role claim", { description: "{ accessToken, user }", errors: [400, 401, 403, 429] })
  login(@Body() dto: AdminLoginDto) {
    return this.auth.adminLogin(dto);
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
