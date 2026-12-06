import { Controller, Get, HttpCode, NotFoundException, ConflictException, Param, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AdPlatform, IntegrationEventStatus, Prisma, PrismaClient } from "@nutropact/database";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import type { AuthUser } from "../../common/types/auth-user";
import { Roles } from "../../common/decorators/roles.decorator";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { ADMIN_ONLY } from "../../common/constants/roles";
import { IntegrationEventQueueService } from "./event-queue/integration-event-queue.service";
import { GoogleService } from "./google/google.service";
import { IntegrationConfigService } from "./integration-config.service";
import { IntegrationEventsQueryDto, PlatformParamDto } from "./dto/integrations.dto";
import type { TestResult } from "./integrations.types";
import { MetaService } from "./meta/meta.service";
import { PinterestService } from "./pinterest/pinterest.service";
import { TikTokService } from "./tiktok/tiktok.service";

const PLATFORMS = [AdPlatform.META, AdPlatform.GOOGLE, AdPlatform.TIKTOK, AdPlatform.PINTEREST] as const;
const FAILED: IntegrationEventStatus[] = [IntegrationEventStatus.FAILED, IntegrationEventStatus.RETRYING, IntegrationEventStatus.DEAD];

/** Credentials and event payloads (hashed PII) are involved, so everything here is admin-only. */
@ApiTags("Admin / Integrations")
@ApiBearerAuth()
@Roles(...ADMIN_ONLY)
@Controller("admin/integrations")
export class IntegrationsController {
  constructor(
    private readonly prisma: PrismaClient, private readonly config: IntegrationConfigService, private readonly queue: IntegrationEventQueueService,
    private readonly meta: MetaService, private readonly google: GoogleService, private readonly tiktok: TikTokService, private readonly pinterest: PinterestService,
  ) {}

  @Get("status")
  @ApiDoc("Per-platform: configured, events sent today, failed today, dead events", { errors: [401, 403] })
  async status() {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const [today, dead] = await Promise.all([
      this.prisma.integrationEventLog.groupBy({ by: ["platform", "status"], where: { createdAt: { gte: start } }, _count: { _all: true } }),
      this.prisma.integrationEventLog.groupBy({ by: ["platform"], where: { status: IntegrationEventStatus.DEAD }, _count: { _all: true } }),
    ]);
    const count = (p: AdPlatform, pred: (s: IntegrationEventStatus) => boolean) => today.filter((r) => r.platform === p && pred(r.status)).reduce((n, r) => n + r._count._all, 0);
    const out: Record<string, { configured: boolean; eventsSentToday: number; failedToday: number; dead: number }> = {};
    for (const p of PLATFORMS) {
      out[p.toLowerCase()] = {
        configured: await this.config.isConfigured(p, true), eventsSentToday: count(p, (s) => s === IntegrationEventStatus.SENT), failedToday: count(p, (s) => FAILED.includes(s)),
        dead: dead.find((d) => d.platform === p)?._count._all ?? 0,
      };
    }
    return { ...out, deadTotal: dead.reduce((n, d) => n + d._count._all, 0) };
  }

  @Post(":platform/test") @HttpCode(200)
  @ApiDoc("Send a test PageView through the platform's server API (does not touch the event log)", { errors: [400, 401, 403] })
  async test(@Param() { platform }: PlatformParamDto): Promise<TestResult> {
    return platform === "meta" ? this.meta.sendTest() : platform === "google" ? this.google.sendTest() : platform === "pinterest" ? this.pinterest.sendTest() : this.tiktok.sendTest();
  }

  @Get("events")
  @ApiDoc("Integration event log (paginated; filters: platform, status, dateFrom, dateTo)", { errors: [401, 403] })
  async events(@Query() q: IntegrationEventsQueryDto) {
    const where: Prisma.IntegrationEventLogWhereInput = {
      ...(q.platform ? { platform: q.platform } : {}), ...(q.status ? { status: q.status } : {}),
      ...(q.dateFrom || q.dateTo ? { createdAt: { ...(q.dateFrom ? { gte: q.dateFrom } : {}), ...(q.dateTo ? { lte: q.dateTo } : {}) } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.integrationEventLog.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" } }),
      this.prisma.integrationEventLog.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  @Post("events/:id/retry") @HttpCode(200)
  @ApiDoc("Retry a DEAD event: reset attempts and queue it again", { errors: [401, 403, 404, 409] })
  async retry(@Param("id") id: string, @CurrentUser() admin: AuthUser) {
    const log = await this.prisma.integrationEventLog.findUnique({ where: { id }, select: { status: true } });
    if (!log) throw new NotFoundException("Event not found");
    if (log.status !== IntegrationEventStatus.DEAD) throw new ConflictException("Only DEAD events can be retried");
    await this.queue.retry(id);
    await this.prisma.auditLog.create({ data: { adminUserId: admin.id, action: "INTEGRATION_EVENT_RETRY", entity: "IntegrationEventLog", entityId: id } });
    return this.prisma.integrationEventLog.findUnique({ where: { id } });
  }
}
