import { Controller, Get, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_WRITE } from "../../../common/constants/roles";
import { ApiDoc } from "../../../common/decorators/api-doc.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { AttributionQueryDto } from "../dto/advertising.dto";
import { AttributionService } from "./attribution.service";

@ApiTags("Admin / Advertising / Attribution")
@ApiBearerAuth()
@Roles(...ADMIN_WRITE)
@Controller("admin/advertising/attribution")
export class AttributionController {
  constructor(private readonly attribution: AttributionService) {}

  @Get()
  @ApiDoc("Paginated conversion attributions", { errors: [400, 401, 403] })
  report(@Query() q: AttributionQueryDto) {
    return this.attribution.report(q);
  }
}
