import { Body, Controller, Get, HttpCode, Post, Query, Req } from "@nestjs/common";
import { validateRedirectUrl } from "../../common/security/redirect.util";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../common/types/auth-user";
import { AuthService, ClientContext } from "./auth.service";
import { VerificationService } from "./verification.service";
import { ForgotPasswordDto, LoginDto, RefreshTokenDto, RegisterDto, ResendVerificationDto, ResetPasswordDto, VerifyEmailDto, VerifyPhoneDto } from "./dto/auth.dto";

const FIFTEEN_MIN = 15 * 60 * 1000;
const ctxOf = (req: Request): ClientContext => ({ ip: req.ip, userAgent: req.get("user-agent"), anonymousId: req.get("x-anonymous-id")?.slice(0, 64) || undefined });

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly verification: VerificationService) {}

  @Public()
  @Post("register")
  @ApiDoc("Register a customer account", { status: 201, description: "{ accessToken, refreshToken, user } — or, when the store requires verification, { status: PENDING_EMAIL_VERIFICATION | PENDING_PHONE_VERIFICATION, email, phone } and no tokens", errors: [400, 409, 429, 503] })
  register(@Body() dto: RegisterDto, @Req() req: Request) {
    return this.auth.register(dto, ctxOf(req));
  }

  @Public() @RateLimit({ bucket: "auth-verify", limit: 20, windowMs: FIFTEEN_MIN })
  @Post("verify-email") @HttpCode(200)
  @ApiDoc("Confirm an email address from the link in the verification email", { description: "{ status: VERIFIED } or { status: PENDING_PHONE_VERIFICATION } when a phone OTP is also required (it has just been sent)", errors: [400, 429] })
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.verification.verifyEmail(dto.token);
  }

  @Public() @RateLimit({ bucket: "auth-verify", limit: 20, windowMs: FIFTEEN_MIN })
  @Post("verify-phone") @HttpCode(200)
  @ApiDoc("Confirm the 6-digit phone OTP (5 wrong attempts invalidate the code)", { description: "{ status: VERIFIED }", errors: [400, 429] })
  verifyPhone(@Body() dto: VerifyPhoneDto) {
    return this.verification.verifyPhone(dto.email, dto.code);
  }

  @Public() @RateLimit({ bucket: "auth-resend", limit: 6, windowMs: FIFTEEN_MIN })
  @Post("resend-verification") @HttpCode(200)
  @ApiDoc("Resend the verification email / OTP (60 s cooldown; always answers the same)", { errors: [400, 429] })
  resendVerification(@Body() dto: ResendVerificationDto) {
    return this.verification.resend(dto.email, dto.channel);
  }

  @Public()
  @Post("login") @HttpCode(200)
  @ApiDoc("Login with email or phone + password (10 attempts / 15 min / IP; progressive lockout)", { description: "{ accessToken, refreshToken, user }", errors: [400, 401, 403, 429] })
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

  @Public()
  @Post("forgot-password") @HttpCode(200)
  @ApiDoc("Request a password reset email (always returns the same message)", { errors: [400, 429] })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto);
  }

  @Public()
  @Post("reset-password") @HttpCode(200)
  @ApiDoc("Set a new password using a reset token", { errors: [400, 429] })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto);
  }

  @Public() @Get("redirect")
  @ApiDoc("Open-redirect guard: returns { url } — the given URL if it is a relative path or an allowed (storefront/admin) origin, otherwise '/'", { errors: [] })
  redirect(@Query("url") url: string | undefined, @Req() req: Request) {
    return { url: validateRedirectUrl(url, req.ip) };
  }

  @ApiBearerAuth() @Get("me")
  @ApiDoc("Current authenticated customer", { errors: [401, 403] })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user);
  }
}
