import { Body, Controller, Get, HttpCode, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_WRITE } from "../../../common/constants/roles";
import { ApiDoc } from "../../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../../common/decorators/current-user.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { IdParamDto } from "../../../common/dto/id-param.dto";
import type { AuthUser } from "../../../common/types/auth-user";
import { CreativeSelectorService } from "../creative-selector/creative-selector.service";
import { CampaignQueryDto, CreateCampaignDto, ExcludeCustomerDto, SelectCreativeQueryDto, UpdateCampaignDto } from "../dto/advertising.dto";
import { CampaignsService } from "./campaigns.service";

@ApiTags("Admin / Advertising / Campaigns")
@ApiBearerAuth()
@Roles(...ADMIN_WRITE)
@Controller("admin/advertising/campaigns")
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService, private readonly selector: CreativeSelectorService) {}

  @Get()
  @ApiDoc("Paginated campaigns with performance", { errors: [400, 401, 403] })
  list(@Query() q: CampaignQueryDto) {
    return this.campaigns.list(q);
  }

  @Post()
  @ApiDoc("Create a campaign (optionally with ordered creativeIds)", { status: 201, errors: [400, 401, 403] })
  create(@Body() dto: CreateCampaignDto, @CurrentUser() admin: AuthUser) {
    return this.campaigns.create(dto, admin.id);
  }

  @Get(":id")
  @ApiDoc("Campaign with its creatives (each with performance)", { errors: [401, 403, 404] })
  get(@Param() { id }: IdParamDto) {
    return this.campaigns.get(id);
  }

  @Patch(":id")
  @ApiDoc("Update a campaign (creativeIds replaces the attached creatives)", { errors: [400, 401, 403, 404] })
  update(@Param() { id }: IdParamDto, @Body() dto: UpdateCampaignDto, @CurrentUser() admin: AuthUser) {
    return this.campaigns.update(id, dto, admin.id);
  }

  @Post(":id/activate") @HttpCode(200)
  @ApiDoc("Set status ACTIVE (needs at least one creative)", { errors: [401, 403, 404, 409] })
  activate(@Param() { id }: IdParamDto, @CurrentUser() admin: AuthUser) {
    return this.campaigns.activate(id, admin.id);
  }

  @Post(":id/pause") @HttpCode(200)
  @ApiDoc("Set status PAUSED", { errors: [401, 403, 404, 409] })
  pause(@Param() { id }: IdParamDto, @CurrentUser() admin: AuthUser) {
    return this.campaigns.pause(id, admin.id);
  }

  @Get(":id/performance")
  @ApiDoc("Campaign performance (zeros + hasData:false without enough data)", { errors: [401, 403, 404] })
  performance(@Param() { id }: IdParamDto) {
    return this.campaigns.performance(id);
  }

  @Get(":id/audience-preview")
  @ApiDoc("Estimated audience size from the segment / audience rules (sampled)", { errors: [401, 403, 404] })
  audiencePreview(@Param() { id }: IdParamDto) {
    return this.campaigns.audiencePreview(id);
  }

  @Post(":id/exclude-customer")
  @ApiDoc("Exclude a customer or anonymous ID from this campaign", { status: 201, errors: [400, 401, 403, 404] })
  exclude(@Param() { id }: IdParamDto, @Body() dto: ExcludeCustomerDto, @CurrentUser() admin: AuthUser) {
    return this.campaigns.exclude(id, dto, admin.id);
  }

  @Get(":id/exclusions")
  @ApiDoc("Exclusions of this campaign", { errors: [401, 403, 404] })
  exclusions(@Param() { id }: IdParamDto) {
    return this.campaigns.exclusions(id);
  }

  // TODO(Step 9): the public serving path will call CreativeSelectorService directly; this read-only endpoint lets admins test the rules.
  @Get(":id/select-creative")
  @ApiDoc("Which creative would be served to this visitor right now (null = none eligible). Read-only.", { errors: [400, 401, 403, 404] })
  async select(@Param() { id }: IdParamDto, @Query() q: SelectCreativeQueryDto) {
    if (!(await this.campaigns.performance(id).then(() => true).catch(() => false))) throw new NotFoundException("Campaign not found");
    const c = await this.selector.selectCreative(id, { customerId: q.customerId, anonymousId: q.anonymousId, platform: q.platform });
    return { creative: c ? { id: c.id, name: c.name, headline: c.headline, priority: c.priority } : null };
  }
}
