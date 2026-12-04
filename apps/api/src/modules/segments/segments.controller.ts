import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { PaginationDto } from "../../common/dto/pagination.dto";
import type { AuthUser } from "../../common/types/auth-user";
import { CreateSegmentDto, PreviewSegmentDto, UpdateSegmentDto } from "./dto/segment.dto";
import { SegmentEvaluationService } from "./segment-evaluation.service";
import { SegmentsService } from "./segments.service";

@ApiTags("Admin / Segments")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/segments")
export class AdminSegmentsController {
  constructor(private readonly segments: SegmentsService, private readonly evaluation: SegmentEvaluationService) {}

  @Get()
  @ApiDoc("List segments with member counts", { errors: [401, 403] })
  list() {
    return this.segments.list();
  }

  @Roles(...ADMIN_WRITE) @Post("preview") @HttpCode(200)
  @ApiDoc("Estimate how many customers match a rule set (sampled; nothing is saved)", { errors: [400, 401, 403] })
  preview(@Body() dto: PreviewSegmentDto) {
    return this.evaluation.preview(dto.rules);
  }

  @Roles(...ADMIN_WRITE) @Post()
  @ApiDoc("Create a segment", { status: 201, errors: [400, 401, 403] })
  create(@Body() dto: CreateSegmentDto, @CurrentUser() admin: AuthUser) {
    return this.segments.create(dto, admin.id);
  }

  @Get(":id")
  @ApiDoc("Segment detail incl. rules and the latest evaluation run", { errors: [401, 403, 404] })
  get(@Param() { id }: IdParamDto) {
    return this.segments.get(id);
  }

  @Roles(...ADMIN_WRITE) @Patch(":id")
  @ApiDoc("Update a segment", { errors: [400, 401, 403, 404] })
  update(@Param() { id }: IdParamDto, @Body() dto: UpdateSegmentDto, @CurrentUser() admin: AuthUser) {
    return this.segments.update(id, dto, admin.id);
  }

  @Roles(...ADMIN_WRITE) @Delete(":id")
  @ApiDoc("Soft-delete a segment", { errors: [401, 403, 404] })
  remove(@Param() { id }: IdParamDto, @CurrentUser() admin: AuthUser) {
    return this.segments.remove(id, admin.id);
  }

  @Roles(...ADMIN_WRITE) @Post(":id/evaluate") @HttpCode(202)
  @ApiDoc("Queue a background evaluation of all customers. Returns immediately; poll GET :id → lastEvaluation for { added, removed, total }", { status: 202, errors: [401, 403, 404, 409] })
  evaluate(@Param() { id }: IdParamDto) {
    return this.evaluation.startRun(id);
  }

  @Get(":id/members")
  @ApiDoc("Paginated active members", { errors: [400, 401, 403, 404] })
  members(@Param() { id }: IdParamDto, @Query() q: PaginationDto) {
    return this.segments.members(id, q);
  }
}
