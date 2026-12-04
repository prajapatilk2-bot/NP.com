import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_WRITE } from "../../../common/constants/roles";
import { ApiDoc } from "../../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../../common/decorators/current-user.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { IdParamDto } from "../../../common/dto/id-param.dto";
import type { AuthUser } from "../../../common/types/auth-user";
import { CreateCreativeDto, CreativeQueryDto, UpdateCreativeDto } from "../dto/advertising.dto";
import { CreativesService } from "./creatives.service";

@ApiTags("Admin / Advertising / Creatives")
@ApiBearerAuth()
@Roles(...ADMIN_WRITE)
@Controller("admin/advertising/creatives")
export class CreativesController {
  constructor(private readonly creatives: CreativesService) {}

  @Get()
  @ApiDoc("Paginated creatives with performance stats", { errors: [400, 401, 403] })
  list(@Query() q: CreativeQueryDto) {
    return this.creatives.list(q);
  }

  @Post()
  @ApiDoc("Create a creative (performance counters cannot be set)", { status: 201, errors: [400, 401, 403] })
  create(@Body() dto: CreateCreativeDto, @CurrentUser() admin: AuthUser) {
    return this.creatives.create(dto, admin.id);
  }

  @Get(":id")
  @ApiDoc("One creative", { errors: [401, 403, 404] })
  get(@Param() { id }: IdParamDto) {
    return this.creatives.get(id);
  }

  @Patch(":id")
  @ApiDoc("Update a creative", { errors: [400, 401, 403, 404] })
  update(@Param() { id }: IdParamDto, @Body() dto: UpdateCreativeDto, @CurrentUser() admin: AuthUser) {
    return this.creatives.update(id, dto, admin.id);
  }

  @Delete(":id")
  @ApiDoc("Soft delete (status ARCHIVED)", { errors: [401, 403, 404] })
  remove(@Param() { id }: IdParamDto, @CurrentUser() admin: AuthUser) {
    return this.creatives.archive(id, admin.id);
  }

  @Get(":id/performance")
  @ApiDoc("Impressions, clicks, CTR, conversions, revenue, spend, ROAS (zeros + hasData:false without enough data)", { errors: [401, 403, 404] })
  performance(@Param() { id }: IdParamDto) {
    return this.creatives.performance(id);
  }
}
