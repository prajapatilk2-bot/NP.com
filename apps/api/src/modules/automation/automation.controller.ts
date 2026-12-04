import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_ONLY, ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { CreateWorkflowDto, EnrollmentsQueryDto, IdParamDto, TriggerWorkflowDto, UpdateWorkflowDto, WorkflowStatusDto } from "./dto/automation.dto";
import { EnrollmentService } from "./enrollment.service";
import { WorkflowService } from "./workflow.service";

@ApiTags("Admin / Automation")
@ApiBearerAuth()
@Controller("admin/automation")
export class AutomationController {
  constructor(private readonly workflows: WorkflowService, private readonly enrollment: EnrollmentService) {}

  @Get("stats") @Roles(...ADMIN_READ)
  @ApiDoc("Dashboard stats: active workflows, enrolled/messages/goals today, average conversion", { errors: [401, 403] })
  stats() { return this.workflows.stats(); }

  @Get("workflows") @Roles(...ADMIN_READ)
  @ApiDoc("All workflows with enrolled count, conversion rate and last fired", { errors: [401, 403] })
  list() { return this.workflows.list(); }

  @Post("workflows") @Roles(...ADMIN_WRITE)
  @ApiDoc("Create a workflow (always starts as DRAFT)", { errors: [400, 401, 403] })
  create(@Body() dto: CreateWorkflowDto) { return this.workflows.create(dto); }

  @Get("workflows/:id") @Roles(...ADMIN_READ)
  @ApiDoc("Workflow with steps, enrollment stats and the 20 most recent enrollments", { errors: [401, 403, 404] })
  get(@Param() { id }: IdParamDto) { return this.workflows.get(id); }

  @Patch("workflows/:id") @Roles(...ADMIN_WRITE)
  @ApiDoc("Update a workflow; supplying steps replaces ALL steps", { errors: [400, 401, 403, 404] })
  update(@Param() { id }: IdParamDto, @Body() dto: UpdateWorkflowDto) { return this.workflows.update(id, dto); }

  @Patch("workflows/:id/status") @Roles(...ADMIN_ONLY)
  @ApiDoc("Activate / pause / archive. Activating validates ≥1 Send step, an End step and WhatsApp configuration", { errors: [400, 401, 403, 404] })
  setStatus(@Param() { id }: IdParamDto, @Body() dto: WorkflowStatusDto) { return this.workflows.setStatus(id, dto.status); }

  /** Spec lists this as POST; accepted alongside PATCH so either verb works. */
  @Post("workflows/:id/status") @HttpCode(200) @Roles(...ADMIN_ONLY)
  @ApiDoc("Same as PATCH …/status", { errors: [400, 401, 403, 404] })
  setStatusPost(@Param() { id }: IdParamDto, @Body() dto: WorkflowStatusDto) { return this.workflows.setStatus(id, dto.status); }

  @Post("workflows/:id/trigger") @HttpCode(200) @Roles(...ADMIN_ONLY)
  @ApiDoc("Manually enroll a segment's members (or specific customerIds). Returns {enrolled, skipped}", { errors: [400, 401, 403, 404] })
  trigger(@Param() { id }: IdParamDto, @Body() dto: TriggerWorkflowDto) { return this.enrollment.triggerManually(id, dto); }

  @Get("enrollments") @Roles(...ADMIN_READ)
  @ApiDoc("Enrollments (paginated; filters workflowId, status, dateFrom, dateTo)", { errors: [401, 403] })
  async enrollments(@Query() q: EnrollmentsQueryDto) {
    const { rows, total } = await this.enrollment.list({ ...q, ...skipTake(q) });
    return paginated(rows, total, q);
  }
}
