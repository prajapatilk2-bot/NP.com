import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient, WorkflowEnrollmentStatus, WorkflowStatus, WorkflowStepType } from "@nutropact/database";
import { toJson } from "../../common/utils/json.util";
import { WhatsAppConfigService } from "../whatsapp/whatsapp-config.service";
import { CONDITION_FIELDS, CONDITION_OPERATORS, UNIT_MS } from "./automation.constants";
import type { CreateWorkflowDto, StepDto, UpdateWorkflowDto } from "./dto/automation.dto";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

@Injectable()
export class WorkflowService {
  constructor(private readonly prisma: PrismaClient, private readonly wa: WhatsAppConfigService) {}

  /** Validates step configs and normalises them. Throws 400 with a step-specific message. */
  async validateSteps(steps: StepDto[]): Promise<{ stepType: WorkflowStepType; config: Prisma.InputJsonValue }[]> {
    const out: { stepType: WorkflowStepType; config: Prisma.InputJsonValue }[] = [];
    for (const [i, s] of steps.entries()) {
      const c = s.config ?? {};
      const bad = (m: string) => new BadRequestException(`Step ${i + 1} (${s.stepType}): ${m}`);
      switch (s.stepType) {
        case "WAIT":
          if (!Number.isInteger(c.amount) || (c.amount as number) < 1 || (c.amount as number) > 365) throw bad("amount must be a whole number between 1 and 365");
          if (!(typeof c.unit === "string" && c.unit in UNIT_MS)) throw bad("unit must be minutes, hours or days");
          break;
        case "SEND_WHATSAPP": {
          if (typeof c.templateId !== "string" || !c.templateId) throw bad("templateId is required");
          if (!(await this.prisma.whatsAppTemplate.findUnique({ where: { name: c.templateId }, select: { id: true } }))) throw bad(`template "${c.templateId}" does not exist`);
          if (c.params !== undefined && (!isObj(c.params) || Object.values(c.params).some((v) => typeof v !== "string"))) throw bad("params must map parameter numbers to strings");
          break;
        }
        case "ADD_TO_SEGMENT":
        case "REMOVE_FROM_SEGMENT":
          if (typeof c.segmentId !== "string" || !(await this.prisma.customerSegment.findFirst({ where: { id: c.segmentId, deletedAt: null }, select: { id: true } }))) throw bad("segmentId must reference an existing segment");
          break;
        case "CONDITION":
          if (!(CONDITION_FIELDS as readonly string[]).includes(c.field as string)) throw bad(`field must be one of ${CONDITION_FIELDS.join(", ")}`);
          if (!(CONDITION_OPERATORS as readonly string[]).includes(c.operator as string)) throw bad(`operator must be one of ${CONDITION_OPERATORS.join(", ")}`);
          if (c.value === undefined) throw bad("value is required");
          for (const k of ["trueNextStepOrder", "falseNextStepOrder"]) if (!Number.isInteger(c[k]) || (c[k] as number) < 0 || (c[k] as number) >= steps.length) throw bad(`${k} must point at an existing step`);
          break;
        case "END": break;
      }
      out.push({ stepType: s.stepType, config: toJson(s.stepType === "END" ? {} : c) });
    }
    return out;
  }

  async list() {
    const [workflows, enrolled, goals, last] = await Promise.all([
      this.prisma.workflowDefinition.findMany({ orderBy: [{ isBuiltIn: "desc" }, { createdAt: "asc" }], include: { _count: { select: { steps: true } } } }),
      this.prisma.workflowEnrollment.groupBy({ by: ["workflowId"], _count: { _all: true } }),
      this.prisma.workflowEnrollment.groupBy({ by: ["workflowId"], where: { goalAchievedAt: { not: null } }, _count: { _all: true } }),
      this.prisma.workflowEnrollment.groupBy({ by: ["workflowId"], _max: { startedAt: true } }),
    ]);
    return workflows.map((w) => {
      const n = enrolled.find((e) => e.workflowId === w.id)?._count._all ?? 0;
      const g = goals.find((e) => e.workflowId === w.id)?._count._all ?? 0;
      return { ...w, stepCount: w._count.steps, enrolledCount: n, conversionRate: n ? Math.round((g / n) * 1000) / 10 : 0, lastFiredAt: last.find((e) => e.workflowId === w.id)?._max.startedAt ?? null };
    });
  }

  async get(id: string) {
    const w = await this.prisma.workflowDefinition.findUnique({ where: { id }, include: { steps: { orderBy: { stepOrder: "asc" } } } });
    if (!w) throw new NotFoundException("Workflow not found");
    const grouped = await this.prisma.workflowEnrollment.groupBy({ by: ["status"], where: { workflowId: id }, _count: { _all: true } });
    const n = (s: WorkflowEnrollmentStatus) => grouped.find((g) => g.status === s)?._count._all ?? 0;
    const total = grouped.reduce((a, g) => a + g._count._all, 0);
    const goals = await this.prisma.workflowEnrollment.count({ where: { workflowId: id, goalAchievedAt: { not: null } } });
    const recent = await this.prisma.workflowEnrollment.findMany({ where: { workflowId: id }, orderBy: { startedAt: "desc" }, take: 20, include: { customer: { select: { firstName: true, lastName: true } } } });
    return {
      ...w,
      stats: { total, active: n("ACTIVE"), completed: n("COMPLETED"), exited: n("EXITED"), failed: n("FAILED"), goalRate: total ? Math.round((goals / total) * 1000) / 10 : 0 },
      recentEnrollments: recent.map(({ customer, ...e }) => ({ ...e, customerName: `${customer.firstName} ${customer.lastName}`.trim() })),
    };
  }

  async create(dto: CreateWorkflowDto) {
    const steps = dto.steps ? await this.validateSteps(dto.steps) : [];
    const w = await this.prisma.workflowDefinition.create({
      data: {
        name: dto.name.trim(), description: dto.description ?? null, triggerType: dto.triggerType, triggerConfig: toJson(dto.triggerConfig ?? {}), goalEventType: dto.goalEventType ?? null,
        status: WorkflowStatus.DRAFT, isBuiltIn: false, steps: { create: steps.map((s, i) => ({ ...s, stepOrder: i })) },
      },
    });
    return this.get(w.id);
  }

  async update(id: string, dto: UpdateWorkflowDto) {
    const existing = await this.prisma.workflowDefinition.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Workflow not found");
    const steps = dto.steps ? await this.validateSteps(dto.steps) : null;
    await this.prisma.$transaction([
      ...(steps ? [this.prisma.workflowStep.deleteMany({ where: { workflowId: id } }), this.prisma.workflowStep.createMany({ data: steps.map((s, i) => ({ ...s, workflowId: id, stepOrder: i })) })] : []),
      this.prisma.workflowDefinition.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}), ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.triggerType !== undefined ? { triggerType: dto.triggerType } : {}), ...(dto.triggerConfig !== undefined ? { triggerConfig: toJson(dto.triggerConfig) } : {}),
          ...(dto.goalEventType !== undefined ? { goalEventType: dto.goalEventType || null } : {}),
        },
      }),
    ]);
    return this.get(id);
  }

  async setStatus(id: string, status: "active" | "paused" | "archived") {
    const w = await this.prisma.workflowDefinition.findUnique({ where: { id }, include: { steps: true } });
    if (!w) throw new NotFoundException("Workflow not found");
    if (status === "active") {
      if (w.status === WorkflowStatus.ARCHIVED) throw new BadRequestException("Archived workflows cannot be activated");
      const sends = w.steps.filter((s) => s.stepType === "SEND_WHATSAPP");
      if (!sends.length) throw new BadRequestException("A workflow needs at least one Send WhatsApp step before it can be activated");
      if (!w.steps.some((s) => s.stepType === "END")) throw new BadRequestException("A workflow needs an End step before it can be activated");
      if (!(await this.wa.isConfigured())) throw new BadRequestException("WhatsApp is not configured. Add your WhatsApp Business credentials first (Automation → WhatsApp).");
      const names = [...new Set(sends.map((s) => (s.config as { templateId?: string }).templateId).filter((x): x is string => !!x))];
      const inactive = await this.prisma.whatsAppTemplate.findMany({ where: { name: { in: names }, isActive: false }, select: { name: true } });
      if (inactive.length) throw new BadRequestException(`Template(s) inactive: ${inactive.map((t) => t.name).join(", ")}`);
    }
    await this.prisma.workflowDefinition.update({ where: { id }, data: { status: status.toUpperCase() as WorkflowStatus } });
    return this.get(id);
  }

  async stats() {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const [active, enrolledToday, messagesToday, goalsToday, enrolledTotal, goalsTotal] = await Promise.all([
      this.prisma.workflowDefinition.count({ where: { status: WorkflowStatus.ACTIVE } }),
      this.prisma.workflowEnrollment.count({ where: { startedAt: { gte: start } } }),
      this.prisma.whatsAppMessage.count({ where: { createdAt: { gte: start }, status: { in: ["SENT", "DELIVERED", "READ"] }, workflowStepLogId: { not: null } } }),
      this.prisma.workflowEnrollment.count({ where: { goalAchievedAt: { gte: start } } }),
      this.prisma.workflowEnrollment.count({ where: { workflow: { goalEventType: { not: null } } } }),
      this.prisma.workflowEnrollment.count({ where: { goalAchievedAt: { not: null } } }),
    ]);
    return { activeWorkflows: active, enrolledToday, messagesSentToday: messagesToday, goalAchievementsToday: goalsToday, avgConversionRate: enrolledTotal ? Math.round((goalsTotal / enrolledTotal) * 1000) / 10 : 0 };
  }
}
