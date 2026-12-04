import { BadRequestException, Body, Controller, Get, Headers, HttpCode, NotFoundException, Param, Post, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { PrismaClient } from "@nutropact/database";
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import type { Request } from "express";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentCustomer, CurrentUser, OptionalCustomer } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { ADMIN_WRITE } from "../../common/constants/roles";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../common/types/auth-user";
import { ConsentService } from "./consent.service";

class RecordConsentDto {
  @IsOptional() @IsBoolean() analytics?: boolean;
  @IsOptional() @IsBoolean() marketingEmail?: boolean;
  @IsOptional() @IsBoolean() whatsappMarketing?: boolean;
  @IsIn(["banner", "checkout", "profile"]) source!: "banner" | "checkout" | "profile";
}
class AdminConsentDto { @IsBoolean() whatsappMarketing!: boolean }
class IdDto { @IsString() @MaxLength(40) id!: string }

@ApiTags("Consent")
@Controller("consent")
export class ConsentController {
  constructor(private readonly consent: ConsentService) {}

  @Public() @Post("record") @HttpCode(201)
  @RateLimit({ bucket: "consent-record", limit: 60, windowMs: 60_000 })
  @ApiDoc("Record a consent choice (public; customer taken from the JWT if present, else X-Anonymous-ID)", { errors: [400, 429] })
  async record(@Body() dto: RecordConsentDto, @Req() req: Request, @OptionalCustomer() user?: AuthUser, @Headers("x-anonymous-id") anonId?: string) {
    const anonymousId = anonId && /^[\w-]{8,64}$/.test(anonId) ? anonId : undefined;
    const recorded = await this.consent.record(dto, { customerId: user?.id, anonymousId, ipAddress: req.ip, userAgent: req.headers["user-agent"] }, dto.source);
    return { recorded };
  }

  @Get("status") @ApiBearerAuth()
  @ApiDoc("The signed-in customer's current WhatsApp opt-in state", { errors: [401, 403] })
  status(@CurrentCustomer() user: AuthUser) { return this.consent.status(user.id); }
}

@ApiTags("Admin / Customers")
@ApiBearerAuth()
@Roles(...ADMIN_WRITE)
@Controller("admin/customers/:id/consent")
export class AdminConsentController {
  constructor(private readonly consent: ConsentService, private readonly prisma: PrismaClient) {}

  @Post() @HttpCode(200)
  @ApiDoc("Admin: revoke (or record) a customer's WhatsApp marketing consent — logged with source admin_removed", { errors: [401, 403, 404] })
  async set(@Param() { id }: IdDto, @Body() dto: AdminConsentDto, @Req() req: Request, @CurrentUser() admin?: AuthUser) {
    if (!(await this.prisma.customer.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException("Customer not found");
    // Admins may only withdraw consent; granting must come from the customer.
    if (dto.whatsappMarketing) throw new BadRequestException("Consent can only be granted by the customer");
    await this.consent.record({ whatsappMarketing: false }, { customerId: id, ipAddress: req.ip, userAgent: `admin:${admin?.id ?? "unknown"}` }, "admin_removed");
    return { whatsappMarketing: await this.consent.hasWhatsAppConsent(id) };
  }
}
