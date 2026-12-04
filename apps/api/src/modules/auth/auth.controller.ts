import { Body, Controller, Get, HttpCode, Post, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../common/types/auth-user";
import { AuthService, ClientContext } from "./auth.service";
import { ForgotPasswordDto, LoginDto, RefreshTokenDto, RegisterDto, ResetPasswordDto } from "./dto/auth.dto";

const FIFTEEN_MIN = 15 * 60 * 1000;
const ctxOf = (req: Request): ClientContext => ({ ip: req.ip, userAgent: req.get("user-agent"), anonymousId: req.get("x-anonymous-id")?.slice(0, 64) || undefined });

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public() @RateLimit({ bucket: "auth-register", limit: 10, windowMs: FIFTEEN_MIN })
  @Post("register")
  @ApiDoc("Register a customer account", { status: 201, description: "{ accessToken, refreshToken, user }", errors: [400, 409, 429] })
  register(@Body() dto: RegisterDto, @Req() req: Request) {
    return this.auth.register(dto, ctxOf(req));
  }

  @Public() @RateLimit({ bucket: "auth-login", limit: 5, windowMs: FIFTEEN_MIN })
  @Post("login") @HttpCode(200)
  @ApiDoc("Login with email or phone + password (5 attempts / 15 min / IP)", { description: "{ accessToken, refreshToken, user }", errors: [400, 401, 403, 429] })
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto, ctxOf(req));
  }

  @Public() @RateLimit({ bucket: "auth-refresh", limit: 30, windowMs: FIFTEEN_MIN })
  @Post("refresh") @HttpCode(200)
  @ApiDoc("Exchange a refresh token for a new token pair (rotating)", { description: "{ accessToken, refreshToken }", errors: [400, 401, 429] })
  refresh(@Body() dto: RefreshTokenDto, @Req() req: Request) {
    return this.auth.refresh(dto.refreshToken, ctxOf(req));
  }

  @Public()
  @Post("logout") @HttpCode(200)
  @ApiDoc("Invalidate the session for the given refresh token", { errors: [400] })
  logout(@Body() dto: RefreshTokenDto) {
    return this.auth.logout(dto.refreshToken);
  }

  @Public() @RateLimit({ bucket: "auth-forgot", limit: 5, windowMs: FIFTEEN_MIN })
  @Post("forgot-password") @HttpCode(200)
  @ApiDoc("Request a password reset email (always returns the same message)", { errors: [400, 429] })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto);
  }

  @Public() @RateLimit({ bucket: "auth-reset", limit: 10, windowMs: FIFTEEN_MIN })
  @Post("reset-password") @HttpCode(200)
  @ApiDoc("Set a new password using a reset token", { errors: [400, 429] })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto);
  }

  @ApiBearerAuth() @Get("me")
  @ApiDoc("Current authenticated customer", { errors: [401, 403] })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user);
  }
}
