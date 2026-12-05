import { Controller, Get, HttpCode, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { PredictiveService } from "./predictive.service";

@ApiTags("Admin / Predictive")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/predictive")
export class PredictiveController {
  constructor(private readonly predictive: PredictiveService) {}

  @Get("stats")
  @ApiDoc("Churn distribution, RFM segment breakdown, top-10 predicted LTV and the smart segments", { errors: [401, 403] })
  stats() { return this.predictive.stats(); }

  @Roles(...ADMIN_WRITE) @Post("recompute") @HttpCode(200)
  @ApiDoc("Queue a predictive-compute job now", { errors: [401, 403, 503] })
  recompute() { return this.predictive.enqueue("manual"); }
}
