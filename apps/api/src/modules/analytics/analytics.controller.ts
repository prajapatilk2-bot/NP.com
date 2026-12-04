import { Body, Controller, Get, HttpCode, Post, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ADMIN_READ } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { OptionalCustomer } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import type { AuthUser } from "../../common/types/auth-user";
import { AnalyticsService } from "./analytics.service";
import { EventsQueryDto, IngestEventDto } from "./dto/analytics.dto";

@ApiTags("Analytics")
@Controller("analytics")
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Public() @Post("events") @HttpCode(202)
  @ApiDoc("Ingest a visitor event (async; always 202 for a valid body)", { status: 202, description: "Accepted", errors: [400] })
  ingest(@Body() dto: IngestEventDto, @Req() req: Request, @OptionalCustomer() user?: AuthUser) {
    this.analytics.ingest(dto, { ip: req.ip, userAgent: req.get("user-agent"), customerId: user?.id }); // not awaited, cannot throw
    return { accepted: true };
  }
}

@ApiTags("Admin / Analytics")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/analytics")
export class AdminAnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get("summary")
  @ApiDoc("Dashboard summary: page views, orders, revenue, active visitors, top products", { errors: [401, 403] })
  summary() {
    return this.analytics.summary();
  }

  @Get("events")
  @ApiDoc("Paginated visitor events with filters", { errors: [400, 401, 403] })
  events(@Query() q: EventsQueryDto) {
    return this.analytics.events(q);
  }
}
