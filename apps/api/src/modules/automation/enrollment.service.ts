import { InjectQueue } from "@nestjs/bull";
import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient, WorkflowEnrollmentStatus, WorkflowStatus, WorkflowTriggerType } from "@nutropact/database";
import type { Queue } from "bull";
import { toJson } from "../../common/utils/json.util";
import { CART_COOLDOWN_MS, type EnrollJob, type StepJob } from "./automation.constants";

const JOB_OPTS = { removeOnComplete: true, removeOnFail: 100, attempts: 1 } as const;

@Injectable()
export class EnrollmentService {
  private readonly logger = new Logger(EnrollmentService.name);
  private lastLogged = 0;

  constructor(
    private readonly prisma: PrismaClient,
    @InjectQueue("workflow-enrollment") readonly enrollQueue: Queue<EnrollJob | Record<string, unknown>>,
    @InjectQueue("workflow-step") readonly stepQueue: Queue<StepJob>,
  ) {
    for (const q of [this.enrollQueue, this.stepQueue]) {
      q.on("error", (e: Error) => {
        if (Date.now() - this.lastLogged < 30_000) return;
        this.lastLogged = Date.now();
        this.logger.warn(`automation queue error (suppressed for 30s): ${e.message}`);
      });
    }
  }

  /**
   * Whether a customer may be (re-)enrolled. Rules, per trigger:
   *  - never while an enrollment for the same workflow is ACTIVE;
   *  - ORDER_PLACED / ORDER_DELIVERED: once per order; CUSTOMER_REGISTERED: once ever; CART_ABANDONED: at most one per 24h;
   *  - MANUAL: re-runnable (the admin decides) as long as nothing is in flight.
   */
  async canEnroll(workflowId: string, triggerType: WorkflowTriggerType, customerId: string, triggerData?: Record<string, unknown>): Promise<boolean> {
    const base = { workflowId, customerId };
    if (await this.prisma.workflowEnrollment.findFirst({ where: { ...base, status: WorkflowEnrollmentStatus.ACTIVE }, select: { id: true } })) return false;
    switch (triggerType) {
      case WorkflowTriggerType.CUSTOMER_REGISTERED:
        return !(await this.prisma.workflowEnrollment.findFirst({ where: base, select: { id: true } }));
      case WorkflowTriggerType.CART_ABANDONED:
        return !(await this.prisma.workflowEnrollment.findFirst({ where: { ...base, startedAt: { gte: new Date(Date.now() - CART_COOLDOWN_MS) } }, select: { id: true } }));
      case WorkflowTriggerType.ORDER_PLACED:
      case WorkflowTriggerType.ORDER_DELIVERED: {
        const orderId = triggerData?.orderId;
        return typeof orderId !== "string" || !(await this.prisma.workflowEnrollment.findFirst({ where: { ...base, triggerData: { path: ["orderId"], equals: orderId } }, select: { id: true } }));
      }
      default: return true;
    }
  }

  /** Queue an enrollment. The jobId makes concurrent duplicate triggers (e.g. two payment callbacks) collapse into one. */
  async enqueue(job: EnrollJob, dedupeKey?: string): Promise<void> {
    await this.enrollQueue.add("enroll", job, { ...JOB_OPTS, ...(dedupeKey ? { jobId: `enroll:${job.workflowId}:${job.customerId}:${dedupeKey}` } : {}) });
  }

  /** Worker side: creates the enrollment row and queues its first step. */
  async process(job: EnrollJob): Promise<string | null> {
    const wf = await this.prisma.workflowDefinition.findUnique({ where: { id: job.workflowId }, include: { steps: { orderBy: { stepOrder: "asc" }, take: 1 } } });
    if (!wf) return null;
    if (wf.status !== WorkflowStatus.ACTIVE && !(job.force && wf.status === WorkflowStatus.DRAFT)) return null;
    if (!(await this.prisma.customer.findFirst({ where: { id: job.customerId, isActive: true }, select: { id: true } }))) return null;
    if (!(await this.canEnroll(wf.id, wf.triggerType, job.customerId, job.triggerData))) return null;
    const first = wf.steps[0];
    const en = await this.prisma.workflowEnrollment.create({
      data: { workflowId: wf.id, customerId: job.customerId, status: first ? "ACTIVE" : "COMPLETED", currentStepOrder: first?.stepOrder ?? 0, triggerData: toJson(job.triggerData ?? {}), ...(first ? {} : { completedAt: new Date() }) },
    });
    if (first) await this.stepQueue.add({ enrollmentId: en.id, stepOrder: first.stepOrder }, JOB_OPTS);
    return en.id;
  }

  /** Admin: enroll a segment's members and/or specific customers. Draft workflows may be run manually for testing. */
  async triggerManually(workflowId: string, opts: { segmentId?: string; customerIds?: string[]; couponCode?: string }) {
    const wf = await this.prisma.workflowDefinition.findUnique({ where: { id: workflowId }, select: { id: true, status: true, triggerType: true } });
    if (!wf) throw new NotFoundException("Workflow not found");
    if (wf.status === WorkflowStatus.PAUSED || wf.status === WorkflowStatus.ARCHIVED) throw new BadRequestException(`Workflow is ${wf.status.toLowerCase()}`);
    const ids = new Set<string>(opts.customerIds ?? []);
    if (opts.segmentId) {
      if (!(await this.prisma.customerSegment.findFirst({ where: { id: opts.segmentId, deletedAt: null }, select: { id: true } }))) throw new NotFoundException("Segment not found");
      const members = await this.prisma.customerSegmentMembership.findMany({ where: { segmentId: opts.segmentId, isActive: true }, select: { customerId: true }, take: 10_000 });
      members.forEach((m) => ids.add(m.customerId));
    }
    let enrolled = 0, skipped = 0;
    for (const customerId of ids) {
      const triggerData: Record<string, unknown> = { manual: true, ...(opts.couponCode ? { couponCode: opts.couponCode } : {}) };
      if (!(await this.canEnroll(workflowId, WorkflowTriggerType.MANUAL, customerId, triggerData))) { skipped++; continue; }
      try { await this.enqueue({ workflowId, customerId, triggerData, force: true }); enrolled++; } catch (e) { this.logger.warn(`manual enqueue failed: ${(e as Error).message}`); skipped++; }
    }
    return { enrolled, skipped };
  }

  async list(q: { workflowId?: string; status?: WorkflowEnrollmentStatus; dateFrom?: Date; dateTo?: Date; skip: number; take: number }) {
    const where: Prisma.WorkflowEnrollmentWhereInput = {
      ...(q.workflowId ? { workflowId: q.workflowId } : {}), ...(q.status ? { status: q.status } : {}),
      ...(q.dateFrom || q.dateTo ? { startedAt: { ...(q.dateFrom ? { gte: q.dateFrom } : {}), ...(q.dateTo ? { lte: q.dateTo } : {}) } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.workflowEnrollment.findMany({ where, orderBy: { startedAt: "desc" }, skip: q.skip, take: q.take, include: { workflow: { select: { name: true } }, customer: { select: { firstName: true, lastName: true } }, stepLogs: { orderBy: { executedAt: "desc" }, take: 1, select: { stepType: true, status: true, errorMessage: true } } } }),
      this.prisma.workflowEnrollment.count({ where }),
    ]);
    return { rows: rows.map(({ workflow, customer, stepLogs, ...e }) => ({ ...e, workflowName: workflow.name, customerName: `${customer.firstName} ${customer.lastName}`.trim(), lastStep: stepLogs[0] ?? null })), total };
  }
}
