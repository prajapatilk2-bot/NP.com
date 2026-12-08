import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { PrismaClient } from "@nutropact/database";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import { AlertCheckerService } from "./alert-checker.service";
import { CreateAlertRuleDto, RoasCampaignsQueryDto, RoasQueryDto, RoasRangeDto, RoasSyncDto, UpdateAlertRuleDto } from "./dto/roas.dto";
import { parseDay, RoasReportsService } from "./roas-reports.service";
import { RoasPipelineService } from "./roas-scheduler.service";

const DAY = 86_400_000;
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const phoneOf = (s: string) => { const d = s.replace(/[\s\-()+]/g, ""); return /^\d{10,15}$/.test(d) ? d : null; };

/** Recipients must match their channel: email rules need ≥1 email address, WhatsApp rules ≥1 phone number; phones are stored as digits. */
function checkRecipients(channels: string[], recipients: string[]): string[] {
  const clean = recipients.map((r) => r.trim()).filter(Boolean).map((r) => (r.includes("@") ? r.toLowerCase() : phoneOf(r) ?? r));
  const bad = clean.filter((r) => !(EMAIL.test(r) || /^\d{10,15}$/.test(r)));
  if (bad.length) throw new BadRequestException(`Invalid recipient(s): ${bad.join(", ")} — use email addresses or phone numbers with country code`);
  if (channels.includes("email") && !clean.some((r) => r.includes("@"))) throw new BadRequestException("The email channel needs at least one email recipient");
  if (channels.includes("whatsapp") && !clean.some((r) => !r.includes("@"))) throw new BadRequestException("The WhatsApp channel needs at least one phone number");
  return [...new Set(clean)];
}

@ApiTags("Admin / ROAS")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/analytics/roas")
export class RoasController {
  constructor(private readonly reports: RoasReportsService, private readonly pipeline: RoasPipelineService, private readonly alerts: AlertCheckerService, private readonly prisma: PrismaClient) {}

  @Get()
  @ApiDoc("ROAS / ROI / CPA / iROAS / ACoS / MER / PoAS: bucketed rows, period summary, previous-period summary and 7-day sparklines", { errors: [400, 401, 403] })
  roas(@Query() q: RoasQueryDto) { return this.reports.roas(q); }

  @Get("spend-breakdown")
  @ApiDoc("Ad spend per platform per day (INR)", { errors: [400, 401, 403] })
  spend(@Query() q: RoasRangeDto) { return this.reports.spendBreakdown(q); }

  @Get("campaigns")
  @ApiDoc("Per-campaign spend, revenue, ROAS, PoAS, CPA and orders (paginated, sortable)", { errors: [400, 401, 403] })
  campaigns(@Query() q: RoasCampaignsQueryDto) { return this.reports.campaigns(q); }

  @Roles(...ADMIN_WRITE) @RateLimit({ bucket: "roas-sync", limit: 6, windowMs: 60_000 }) @Post("sync") @HttpCode(200)
  @ApiDoc("Sync ad spend from the platforms and recompute metrics for one UTC day (default yesterday)", { errors: [400, 401, 403, 429] })
  async sync(@Body() dto: RoasSyncDto) {
    const date = dto.date ? parseDay(dto.date) : new Date(Date.now() - DAY);
    if (date.getTime() > Date.now()) throw new BadRequestException("date must not be in the future");
    const r = await this.pipeline.run(date);
    return { ok: !r.locked, ...r };
  }

  @Get("alerts")
  @ApiDoc("All alert rules", { errors: [401, 403] })
  listAlerts() { return this.reports.listAlerts(); }

  @Roles(...ADMIN_WRITE) @Post("alerts")
  @ApiDoc("Create an alert rule", { status: 201, errors: [400, 401, 403] })
  create(@Body() dto: CreateAlertRuleDto) {
    const recipients = checkRecipients(dto.channels, dto.recipients);
    return this.prisma.metricsAlertRule.create({ data: { name: dto.name, metric: dto.metric, platform: dto.platform ?? null, campaignId: dto.campaignId ?? null, condition: dto.condition, threshold: dto.threshold, windowDays: dto.windowDays ?? 1, channels: dto.channels, recipients, cooldownHours: dto.cooldownHours ?? 24, isActive: dto.isActive ?? true } });
  }

  @Roles(...ADMIN_WRITE) @Patch("alerts/:id")
  @ApiDoc("Update an alert rule", { errors: [400, 401, 403, 404] })
  async update(@Param() { id }: IdParamDto, @Body() dto: UpdateAlertRuleDto) {
    const cur = await this.reports.getAlert(id);
    const channels = dto.channels ?? cur.channels;
    const recipients = dto.recipients || dto.channels ? checkRecipients(channels, dto.recipients ?? cur.recipients) : undefined;
    return this.prisma.metricsAlertRule.update({ where: { id }, data: {
      ...(dto.name !== undefined && { name: dto.name }), ...(dto.metric !== undefined && { metric: dto.metric }), ...(dto.condition !== undefined && { condition: dto.condition }),
      ...(dto.threshold !== undefined && { threshold: dto.threshold }), ...(dto.windowDays !== undefined && { windowDays: dto.windowDays }), ...(dto.cooldownHours !== undefined && { cooldownHours: dto.cooldownHours }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }), ...("platform" in dto && { platform: dto.platform ?? null }), ...("campaignId" in dto && { campaignId: dto.campaignId ?? null }),
      ...(dto.channels !== undefined && { channels: dto.channels }), ...(recipients && { recipients }),
    } });
  }

  @Roles(...ADMIN_WRITE) @Delete("alerts/:id") @HttpCode(200)
  @ApiDoc("Delete an alert rule", { errors: [401, 403, 404] })
  async remove(@Param() { id }: IdParamDto) { await this.reports.getAlert(id); await this.prisma.metricsAlertRule.delete({ where: { id } }); return { deleted: true }; }

  @Roles(...ADMIN_WRITE) @RateLimit({ bucket: "roas-alert-test", limit: 6, windowMs: 60_000 }) @Post("alerts/:id/test") @HttpCode(200)
  @ApiDoc("Send the alert now to every recipient, regardless of threshold or cooldown (does not start the cooldown)", { errors: [401, 403, 404, 429] })
  async test(@Param() { id }: IdParamDto) {
    const rule = await this.reports.getAlert(id), now = new Date();
    const value = await this.alerts.currentValue(rule, now);
    const results = await this.alerts.deliver(rule, this.alerts.message(rule, value, now, true));
    return { ok: results.some((r) => r.ok), results };
  }
}
