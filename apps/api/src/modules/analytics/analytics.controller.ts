import { Body, Controller, Get, Headers, HttpCode, InternalServerErrorException, Param, Post, Query, Req } from "@nestjs/common";
import { createHmac } from "crypto";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ADMIN_READ } from "../../common/constants/roles";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { OptionalCustomer } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import type { AuthUser } from "../../common/types/auth-user";
import { AnalyticsReportsService } from "./analytics-reports.service";
import { AnalyticsService } from "./analytics.service";
import { Customer360Service } from "./customer360.service";
import { AnonymousIdParamDto, EventsQueryDto, IngestEventDto, JourneyQueryDto, PeriodQueryDto, RevenueQueryDto, SessionsQueryDto, TopProductsQueryDto, TrafficQueryDto } from "./dto/analytics.dto";
import { parseAdCookies } from "../integrations/integrations.util";
import { IdentityService } from "./identity.service";

@ApiTags("Analytics")
@Controller("analytics")
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Public() @Post("events") @HttpCode(202)
  @ApiDoc("Ingest a visitor event (async; always 202 for a valid body)", { status: 202, description: "Accepted", errors: [400] })
  ingest(@Body() dto: IngestEventDto, @Req() req: Request, @OptionalCustomer() user?: AuthUser, @Headers("x-ad-cookies") adCookies?: string) {
    this.analytics.ingest(dto, { ip: req.ip, userAgent: req.get("user-agent"), customerId: user?.id, adCookies: parseAdCookies(adCookies) }); // not awaited, cannot throw
    return { accepted: true };
  }

  // Detailed live sessions (anonymous IDs, customer links, pages) are admin-only: GET /admin/analytics/live.
  // Only the aggregate count is public.
  @Public() @RateLimit({ bucket: "analytics-live-count", limit: 120, windowMs: 60_000 }) @Get("live/count")
  @ApiDoc("Number of visitor sessions active in the last 5 minutes (aggregate only)", { errors: [429] })
  liveCount() {
    return this.analytics.liveCount();
  }
}

@ApiTags("Admin / Analytics")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/analytics")
export class AdminAnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly reports: AnalyticsReportsService,
    private readonly identity: IdentityService,
  ) {}

  @Get("live/count")
  @ApiDoc("Number of sessions active in the last 5 minutes", { errors: [401, 403] })
  liveCount() {
    return this.analytics.liveCount();
  }

  @Get("live")
  @ApiDoc("Sessions active in the last 5 minutes (max 100, most recent first)", { errors: [401, 403] })
  live() {
    return this.analytics.live();
  }

  @Get("sessions")
  @ApiDoc("Paginated visitor sessions", { errors: [400, 401, 403] })
  sessions(@Query() q: SessionsQueryDto) {
    return this.analytics.sessions(q);
  }

  @Get("identity/:anonymousId")
  @ApiDoc("What we know about one anonymous ID", { errors: [400, 401, 403] })
  identityOf(@Param() { anonymousId }: AnonymousIdParamDto) {
    return this.identity.lookup(anonymousId);
  }

  @Get("overview")
  @ApiDoc("Headline numbers for a period", { errors: [400, 401, 403] })
  overview(@Query() q: PeriodQueryDto) {
    return this.reports.overview(q.period);
  }

  @Get("revenue")
  @ApiDoc("Revenue series (paid, non-cancelled orders)", { errors: [400, 401, 403] })
  revenue(@Query() q: RevenueQueryDto) {
    return this.reports.revenue(q);
  }

  @Get("funnel")
  @ApiDoc("30-day conversion funnel from visitor events", { errors: [401, 403] })
  funnel() {
    return this.reports.funnel();
  }

  @Get("top-products")
  @ApiDoc("Top products by views, purchases or revenue", { errors: [400, 401, 403] })
  topProducts(@Query() q: TopProductsQueryDto) {
    return this.reports.topProducts(q);
  }

  @Get("utm-sources")
  @ApiDoc("Order-level UTM attribution: top sources, top campaigns, organic vs paid (30 days)", { errors: [401, 403] })
  utm() { return this.reports.utmSources(); }

  @Get("traffic-sources")
  @ApiDoc("Sessions, conversions and revenue per UTM source", { errors: [400, 401, 403] })
  traffic(@Query() q: TrafficQueryDto) {
    return this.reports.trafficSources(q);
  }

  @Get("cohorts")
  @ApiDoc("8-week signup retention cohorts", { errors: [401, 403] })
  cohorts() {
    return this.reports.cohorts();
  }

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

@ApiTags("Admin / Customers")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/customers")
export class AdminCustomer360Controller {
  constructor(private readonly c360: Customer360Service) {}

  @Get(":id/360")
  @ApiDoc("Customer 360: profile, stats, browsing, sessions, segments, identity links (Redis-cached 5 min)", { errors: [401, 403, 404] })
  full(@Param() { id }: IdParamDto) {
    return this.c360.get(id);
  }

  @Get(":id/journey")
  @ApiDoc("Interleaved orders and visitor events, newest first", { errors: [400, 401, 403, 404] })
  journey(@Param() { id }: IdParamDto, @Query() q: JourneyQueryDto) {
    return this.c360.journey(id, q.limit, q.before);
  }
}

/**
 * Staff preview of the storefront while it is in maintenance mode. Issues a short-lived HMAC token that the storefront redeems at
 * /api/staff-preview (valid 5 minutes there) to set a preview cookie. Needs the same STAFF_PREVIEW_SECRET on the API and the storefront.
 */
@ApiTags("Admin / Storefront preview")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin")
export class StaffPreviewController {
  @Post("staff-preview-token") @HttpCode(200)
  @ApiDoc("Signed, short-lived token for previewing the storefront during maintenance mode", { status: 200, errors: [401, 403, 500] })
  staffPreviewToken(): { token: string } {
    const secret = process.env.STAFF_PREVIEW_SECRET;
    if (!secret) throw new InternalServerErrorException("STAFF_PREVIEW_SECRET not set");
    const ts = Date.now().toString();
    const mac = createHmac("sha256", secret).update(`staff-preview:${ts}`).digest("hex");
    return { token: `${mac}|${ts}` };
  }
}
