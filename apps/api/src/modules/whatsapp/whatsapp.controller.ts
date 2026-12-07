import { UnauthorizedException } from "@nestjs/common";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { Body, ConflictException, Controller, Get, Headers, HttpCode, NotFoundException, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Prisma, PrismaClient } from "@nutropact/database";
import type { Request, Response } from "express";
import { ADMIN_ONLY, ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import { CreateTemplateDto, IdParamDto, UpdateTemplateDto, WhatsAppMessagesQueryDto, WhatsAppTestDto } from "./dto/whatsapp.dto";
import { WhatsAppService } from "./whatsapp.service";

@ApiTags("Admin / WhatsApp")
@ApiBearerAuth()
@Controller("admin/whatsapp")
export class AdminWhatsAppController {
  constructor(private readonly wa: WhatsAppService, private readonly prisma: PrismaClient) {}

  @Get("status") @Roles(...ADMIN_READ)
  @ApiDoc("Configured flag, messages sent/failed today, delivery rate", { errors: [401, 403] })
  status() { return this.wa.status(); }

  @Post("test") @HttpCode(200) @Roles(...ADMIN_ONLY)
  @RateLimit({ bucket: "whatsapp-test", limit: 10, windowMs: 60_000 })
  @ApiDoc("Send a test template to a number (ignores consent; admin use only)", { errors: [400, 401, 403] })
  test(@Body() dto: WhatsAppTestDto) { return this.wa.sendTest(dto.phone, dto.templateName); }

  @Post("test-provider") @HttpCode(200) @Roles(...ADMIN_ONLY)
  @RateLimit({ bucket: "whatsapp-test", limit: 10, windowMs: 60_000 })
  @ApiDoc("Test the ACTIVE WhatsApp provider: sends a template to the admin alert number (Settings admin.alert_phone / env WHATSAPP_ALERT_NUMBER)", { errors: [401, 403] })
  async testProvider(@Body() dto: { templateName?: string }) {
    const phone = (await this.prisma.settings.findUnique({ where: { key: "admin.alert_phone" } }))?.value || process.env.WHATSAPP_ALERT_NUMBER || "";
    if (!phone) return { success: false, error: "No alert number: set the admin alert phone in Settings (or WHATSAPP_ALERT_NUMBER)" };
    const template = dto?.templateName ? { name: dto.templateName } : await this.prisma.whatsAppTemplate.findFirst({ where: { isActive: true }, orderBy: { name: "asc" }, select: { name: true } });
    if (!template) return { success: false, error: "No active WhatsApp template to send — register one first" };
    return { provider: await this.wa.activeProvider(), ...(await this.wa.sendTest(phone, template.name)) };
  }

  @Get("messages") @Roles(...ADMIN_READ)
  @ApiDoc("Message log (paginated; filters status, templateId, dateFrom, dateTo)", { errors: [401, 403] })
  async messages(@Query() q: WhatsAppMessagesQueryDto) {
    const where: Prisma.WhatsAppMessageWhereInput = {
      ...(q.status ? { status: q.status } : {}), ...(q.templateId ? { templateId: q.templateId } : {}),
      ...(q.dateFrom || q.dateTo ? { createdAt: { ...(q.dateFrom ? { gte: q.dateFrom } : {}), ...(q.dateTo ? { lte: q.dateTo } : {}) } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.whatsAppMessage.findMany({ where, orderBy: { createdAt: "desc" }, ...skipTake(q), include: { template: { select: { name: true } }, customer: { select: { firstName: true, lastName: true } } } }),
      this.prisma.whatsAppMessage.count({ where }),
    ]);
    // Phone numbers are masked in the log: last 4 digits only.
    const data = rows.map(({ phone, customer, template, ...m }) => ({ ...m, phone: `••••${phone.slice(-4)}`, templateName: template.name, customerName: `${customer.firstName} ${customer.lastName}`.trim() }));
    return paginated(data, total, q);
  }

  @Get("templates") @Roles(...ADMIN_READ)
  @ApiDoc("All WhatsApp templates", { errors: [401, 403] })
  templates() { return this.prisma.whatsAppTemplate.findMany({ orderBy: { name: "asc" } }); }

  @Post("templates") @Roles(...ADMIN_WRITE)
  @ApiDoc("Register a template (must already be approved in Meta; templateId must match Meta's name)", { errors: [400, 401, 403, 409] })
  async create(@Body() dto: CreateTemplateDto) {
    if (await this.prisma.whatsAppTemplate.findUnique({ where: { name: dto.name } })) throw new ConflictException("A template with that name already exists");
    return this.prisma.whatsAppTemplate.create({ data: { ...dto, language: dto.language ?? "en_US" } });
  }

  @Patch("templates/:id") @Roles(...ADMIN_WRITE)
  @ApiDoc("Update a template", { errors: [400, 401, 403, 404] })
  async update(@Param() { id }: IdParamDto, @Body() dto: UpdateTemplateDto) {
    if (!(await this.prisma.whatsAppTemplate.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException("Template not found");
    return this.prisma.whatsAppTemplate.update({ where: { id }, data: dto });
  }
}

/** Public: called by Meta. Authenticated by the verify token (GET) and the X-Hub-Signature-256 HMAC (POST), not by JWT. */
@ApiTags("WhatsApp")
@Controller(["whatsapp/webhook", "whatsapp/incoming"])
export class WhatsAppWebhookController {
  constructor(private readonly wa: WhatsAppService, private readonly audit: SecurityAuditService) {}

  @Public() @Get()
  @ApiDoc("Meta webhook verification handshake", { errors: [403] })
  async verify(@Query("hub.mode") mode: string, @Query("hub.verify_token") token: string, @Query("hub.challenge") challenge: string, @Res() res: Response) {
    if (await this.wa.verifyChallenge(mode, token)) return res.status(200).type("text/plain").send(String(challenge ?? ""));
    return res.status(403).json({ success: false, error: { message: "Forbidden" } });
  }

  @Public() @Post() @HttpCode(200)
  @RateLimit({ bucket: "whatsapp-webhook", limit: 600, windowMs: 60_000 })
  @ApiDoc("Meta delivery/read statuses and inbound messages (always 200)")
  async receive(@Req() req: Request & { rawBody?: Buffer }, @Headers("x-hub-signature-256") signature: string | undefined) {
    try {
      await this.wa.handleWebhook(req.rawBody, signature);
    } catch (e) {
      if (e instanceof UnauthorizedException) this.audit.log("WEBHOOK_SIGNATURE_FAIL", { ip: req.ip, userAgent: req.get("user-agent"), metadata: { source: "whatsapp" } });
      throw e;
    }
    return { received: true };
  }
}
