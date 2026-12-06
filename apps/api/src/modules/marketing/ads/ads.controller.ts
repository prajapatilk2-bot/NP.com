import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../../common/constants/roles";
import { ApiDoc } from "../../../common/decorators/api-doc.decorator";
import { OptionalCustomer } from "../../../common/decorators/current-user.decorator";
import { Public } from "../../../common/decorators/public.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { IdParamDto } from "../../../common/dto/id-param.dto";
import type { AuthUser } from "../../../common/types/auth-user";
import { AdEventDto, AdminAdsQueryDto, AdStatusDto, CreateAdDto, ServingQueryDto, UpdateAdDto } from "../dto/ads.dto";
import { AdsService } from "./ads.service";

@ApiTags("Sleeping Ads")
@Public()
@Controller("ads")
export class AdsController {
  constructor(private readonly ads: AdsService) {}

  @Get("serving") @ApiDoc("Ads to show for a placement (targeted, shuffled, weighted). Never errors: returns [] on failure")
  serving(@Query() q: ServingQueryDto, @OptionalCustomer() c: AuthUser | undefined, @Headers("x-anonymous-id") anon?: string) {
    return this.ads.serve(q, { customerId: c?.id, anonymousId: anon?.slice(0, 64) });
  }

  @Post("impression") @HttpCode(200) @ApiDoc("Record an ad impression (async)")
  impression(@Body() dto: AdEventDto) { this.ads.track("impressions", dto.adId); return { ok: true }; }

  @Post("click") @HttpCode(200) @ApiDoc("Record an ad click (async)")
  click(@Body() dto: AdEventDto) { this.ads.track("clicks", dto.adId); return { ok: true }; }
}

@ApiTags("Admin / Sleeping Ads")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/sleeping-ads")
export class AdminAdsController {
  constructor(private readonly ads: AdsService) {}

  @Get() @ApiDoc("Sleeping ads (paginated; filters status, adType, placement) + summary stats", { errors: [401, 403] })
  list(@Query() q: AdminAdsQueryDto) { return this.ads.adminList(q); }

  @Get(":id") @ApiDoc("One ad", { errors: [401, 403, 404] })
  get(@Param() { id }: IdParamDto) { return this.ads.get(id); }

  @Get(":id/stats") @ApiDoc("Impressions, clicks and CTR (%)", { errors: [401, 403, 404] })
  stats(@Param() { id }: IdParamDto) { return this.ads.stats(id); }

  @Roles(...ADMIN_WRITE) @Post() @ApiDoc("Create an ad", { errors: [400, 401, 403] })
  create(@Body() dto: CreateAdDto) { return this.ads.create(dto); }

  @Roles(...ADMIN_WRITE) @Patch(":id") @ApiDoc("Update an ad", { errors: [400, 401, 403, 404] })
  update(@Param() { id }: IdParamDto, @Body() dto: UpdateAdDto) { return this.ads.update(id, dto); }

  @Roles(...ADMIN_WRITE) @Patch(":id/status") @ApiDoc("Change ad status", { errors: [400, 401, 403, 404] })
  status(@Param() { id }: IdParamDto, @Body() dto: AdStatusDto) { return this.ads.setStatus(id, dto.status); }

  @Roles(...ADMIN_WRITE) @Delete(":id") @ApiDoc("Delete an ad", { errors: [401, 403, 404] })
  remove(@Param() { id }: IdParamDto) { return this.ads.remove(id); }
}
