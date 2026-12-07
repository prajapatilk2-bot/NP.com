import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from "@nestjs/swagger";
import { PrismaClient } from "@nutropact/database";
import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import { ADMIN_ONLY } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import { SmsService } from "./sms.service";

export class SmsTestDto {
  @ApiPropertyOptional({ description: "Defaults to the admin alert phone (Settings admin.alert_phone)" }) @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @ApiPropertyOptional({ enum: ["text", "otp"], description: "otp: exercises sendOtp (with the WhatsApp fallback) using the dummy code 000000" }) @IsOptional() @IsIn(["text", "otp"]) kind?: "text" | "otp";
}

@ApiTags("Admin / SMS")
@ApiBearerAuth()
@Roles(...ADMIN_ONLY)
@Controller("admin/sms")
export class AdminSmsController {
  constructor(private readonly sms: SmsService, private readonly prisma: PrismaClient) {}

  @Post("test") @HttpCode(200) @RateLimit({ bucket: "sms-test", limit: 5, windowMs: 60_000 })
  @ApiDoc("Send a test SMS through the active provider to the given (default: admin alert) phone", { errors: [400, 401, 403] })
  async test(@Body() dto: SmsTestDto) {
    const phone = dto.phone?.trim() || (await this.prisma.settings.findUnique({ where: { key: "admin.alert_phone" } }))?.value || process.env.WHATSAPP_ALERT_NUMBER || "";
    if (!phone) return { ok: false, error: "No phone number: pass { phone } or set the admin alert phone in Settings" };
    return dto.kind === "otp" ? this.sms.testOtp(phone) : this.sms.test(phone);
  }
}
