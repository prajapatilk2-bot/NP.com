import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { PrismaClient } from "@nutropact/database";
import { IsBoolean, IsNumber, IsOptional, Max, Min } from "class-validator";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { OptionalCustomer } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../common/types/auth-user";
import { ALGO, GLOBAL_SOURCE, SETTING_DEFAULTS, STORED_ALGOS } from "./recommendations.constants";
import { RecommendationsComputer } from "./recommendations.computer";
import { RecommendationsService } from "./recommendations.service";

const ANON_RE = /^[\w-]{8,64}$/;

@ApiTags("Recommendations")
@Public()
@Controller("recommendations")
export class RecommendationsController {
  constructor(private readonly reco: RecommendationsService) {}

  @Get("for-you")
  @ApiDoc("Personalised picks for a signed-in customer; trending for anonymous visitors (max 10, in stock only)")
  forYou(@OptionalCustomer() user?: AuthUser) { return this.reco.forYou(user?.id); }

  @Get("trending")
  @ApiDoc("Globally trending products (max 10, in stock only)")
  trending() { return this.reco.trending(); }

  @Get("settings")
  @ApiDoc("Which recommendation placements are enabled (used by the storefront)")
  settings() { return this.reco.settings(); }

  @Post("click") @HttpCode(200)
  @RateLimit({ bucket: "reco-click", limit: 120, windowMs: 60_000 })
  @ApiDoc("Record a click on a recommended product. Fire-and-forget: always 200")
  click(@Body() body: unknown, @OptionalCustomer() user?: AuthUser, @Headers("x-anonymous-id") anon?: string) {
    this.reco.recordClick(body, { customerId: user?.id, anonymousId: anon && ANON_RE.test(anon) ? anon : undefined });
    return { ok: true };
  }
}

@ApiTags("Recommendations")
@Public()
@Controller("products")
export class ProductRecommendationsController {
  constructor(private readonly reco: RecommendationsService) {}

  @Get(":id/similar")
  @ApiDoc("Viewed-together + same-category blend (max 8)")
  similar(@Param("id") id: string) { return this.reco.similar(id); }

  @Get(":id/bought-together")
  @ApiDoc("Customers also bought (co-purchase, max 5)")
  boughtTogether(@Param("id") id: string) { return this.reco.boughtTogether(id); }
}

@ApiTags("Recommendations")
@Public()
@Controller("cart")
export class CartRecommendationsController {
  constructor(private readonly reco: RecommendationsService) {}

  @Get("recommendations")
  @ApiDoc("Complete-your-order suggestions for the given cart product ids (?productIds=a,b,c; max 5, not cached)")
  forCart(@Query("productIds") productIds?: string) { return this.reco.forCart((productIds ?? "").split(",").map((s) => s.trim()).filter(Boolean)); }
}

class UpdateRecoSettingsDto {
  @IsOptional() @IsBoolean() "recommendations.show_on_pdp"?: boolean;
  @IsOptional() @IsBoolean() "recommendations.show_on_cart"?: boolean;
  @IsOptional() @IsBoolean() "recommendations.show_on_homepage"?: boolean;
  @IsOptional() @IsBoolean() "recommendations.show_post_purchase"?: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(1) "recommendations.min_score_threshold"?: number;
}

@ApiTags("Admin / Recommendations")
@ApiBearerAuth()
@Controller("admin/recommendations")
export class AdminRecommendationsController {
  constructor(private readonly prisma: PrismaClient, private readonly computer: RecommendationsComputer, private readonly reco: RecommendationsService) {}

  @Get("stats") @Roles(...ADMIN_READ)
  @ApiDoc("Last computed, score counts per algorithm, clicks (7d), conversion rate, top trending", { errors: [401, 403] })
  async stats() {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const [last, groups, clicks7, converted7, trending] = await Promise.all([
      this.computer.lastComputedAt(),
      this.prisma.productRecommendationScore.groupBy({ by: ["algorithm"], _count: { _all: true }, _avg: { score: true } }),
      this.prisma.recommendationClick.count({ where: { createdAt: { gte: since } } }),
      this.prisma.recommendationClick.count({ where: { createdAt: { gte: since }, converted: true } }),
      this.prisma.productRecommendationScore.findMany({
        where: { algorithm: ALGO.TRENDING, sourceProductId: GLOBAL_SOURCE }, orderBy: { score: "desc" }, take: 10,
        select: { score: true, targetProduct: { select: { id: true, name: true, slug: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } } } },
      }),
    ]);
    const algorithms = STORED_ALGOS.map((a) => { const g = groups.find((x) => x.algorithm === a); return { algorithm: a, records: g?._count._all ?? 0, avgScore: g?._avg.score ? Math.round(g._avg.score * 1000) / 1000 : 0 }; });
    return {
      lastComputedAt: last?.toISOString() ?? null,
      totalScoreRecords: algorithms.reduce((n, a) => n + a.records, 0),
      algorithmBreakdown: Object.fromEntries(algorithms.map((a) => [a.algorithm, a.records])),
      algorithms,
      clicksLast7Days: clicks7,
      conversionRate: clicks7 ? Math.round((converted7 / clicks7) * 1000) / 10 : 0, // percent
      topTrending: trending.map((t) => ({ ...t.targetProduct, image: t.targetProduct.images[0]?.url ?? null, images: undefined, score: Math.round(t.score * 100) / 100 })),
    };
  }

  @Post("recompute") @HttpCode(200) @Roles(...ADMIN_WRITE)
  @ApiDoc("Queue a recompute of all stored scores right now", { errors: [401, 403, 503] })
  async recompute() { return { queued: await this.computer.enqueue("manual") }; }

  @Get("settings") @Roles(...ADMIN_READ)
  @ApiDoc("Recommendation settings", { errors: [401, 403] })
  settings() { return this.reco.settings(); }

  @Patch("settings") @Roles(...ADMIN_WRITE)
  @ApiDoc("Update recommendation settings (any subset)", { errors: [400, 401, 403] })
  async update(@Body() dto: UpdateRecoSettingsDto) {
    const entries = Object.entries(dto).filter(([k, v]) => k in SETTING_DEFAULTS && v !== undefined);
    await this.prisma.$transaction(entries.map(([key, v]) => this.prisma.settings.upsert({ where: { key }, create: { key, value: String(v) }, update: { value: String(v) } })));
    this.reco.invalidateSettings();
    return this.reco.settings();
  }
}

