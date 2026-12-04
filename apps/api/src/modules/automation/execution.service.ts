import { InjectQueue } from "@nestjs/bull";
import { Injectable, Logger } from "@nestjs/common";
import { Prisma, PrismaClient, VisitorEventType, WorkflowStatus, type WorkflowStep } from "@nutropact/database";
import type { Queue } from "bull";
import { toJson } from "../../common/utils/json.util";
import { scrub } from "../integrations/integrations.util";
import { WhatsAppService } from "../whatsapp/whatsapp.service";
import { MAX_STEPS_PER_ENROLLMENT, UNIT_MS, type StepJob, type WaitUnit } from "./automation.constants";

type Cfg = Record<string, unknown>;
interface Outcome { status: "completed" | "failed" | "skipped"; result?: Record<string, unknown>; error?: string; next?: number | "end"; delayMs?: number }
const JOB_OPTS = { removeOnComplete: true, removeOnFail: 100, attempts: 1 } as const;
const inr = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

/** Executes one workflow step. Never throws: any failure marks the enrollment FAILED and stops (no re-enqueue). */
@Injectable()
export class ExecutionService {
  private readonly logger = new Logger(ExecutionService.name);

  constructor(private readonly prisma: PrismaClient, private readonly wa: WhatsAppService, @InjectQueue("workflow-step") private readonly stepQueue: Queue<StepJob>) {}

  async run(enrollmentId: string, stepOrder: number): Promise<void> {
    let current = stepOrder;
    try {
      const en = await this.prisma.workflowEnrollment.findUnique({
        where: { id: enrollmentId },
        include: { workflow: { include: { steps: { orderBy: { stepOrder: "asc" } } } }, customer: { select: { id: true, firstName: true, phone: true, marketingConsent: true } } },
      });
      if (!en || en.status !== "ACTIVE") return;
      const wf = en.workflow;
      if (wf.status === WorkflowStatus.PAUSED || wf.status === WorkflowStatus.ARCHIVED) {
        await this.finish(en.id, "EXITED", { stepOrder, stepType: "END", status: "skipped", result: { reason: `workflow ${wf.status.toLowerCase()}` } });
        return;
      }
      const executed = await this.prisma.workflowStepLog.count({ where: { enrollmentId } });
      const step = wf.steps.find((s) => s.stepOrder === stepOrder);
      if (!step) { await this.complete(en.id, wf.goalEventType, en.customerId, en.startedAt); return; }
      if (executed >= MAX_STEPS_PER_ENROLLMENT) throw new Error("step limit exceeded (possible condition loop)");

      const out = await this.execute(step, en, wf.steps);
      const log = await this.prisma.workflowStepLog.create({ data: { enrollmentId, stepOrder: step.stepOrder, stepType: step.stepType, status: out.status, result: out.result ? toJson(out.result) : Prisma.JsonNull, errorMessage: out.error ?? null } });
      if (out.result?.messageId) await this.prisma.whatsAppMessage.update({ where: { id: out.result.messageId as string }, data: { workflowStepLogId: log.id } }).catch(() => undefined);
      current = step.stepOrder;

      if (step.stepType === "END" || out.next === "end") { await this.complete(en.id, wf.goalEventType, en.customerId, en.startedAt); return; }
      const next = out.next ?? this.nextOrder(wf.steps, step.stepOrder);
      if (next === null || !wf.steps.some((s) => s.stepOrder === next)) { await this.complete(en.id, wf.goalEventType, en.customerId, en.startedAt); return; }
      await this.prisma.workflowEnrollment.update({ where: { id: en.id }, data: { currentStepOrder: next } });
      await this.stepQueue.add({ enrollmentId: en.id, stepOrder: next }, { ...JOB_OPTS, ...(out.delayMs ? { delay: out.delayMs } : {}) });
    } catch (e) {
      const message = scrub((e as Error).message ?? "unknown error");
      this.logger.warn(`workflow step failed (enrollment ${enrollmentId}, step ${current}): ${message}`);
      try {
        await this.prisma.workflowEnrollment.updateMany({ where: { id: enrollmentId, status: "ACTIVE" }, data: { status: "FAILED", completedAt: new Date() } });
        await this.prisma.workflowStepLog.create({ data: { enrollmentId, stepOrder: current, stepType: "END", status: "failed", errorMessage: message } });
      } catch { /* the DB itself is down; nothing more to do */ }
    }
  }

  private nextOrder(steps: WorkflowStep[], after: number): number | null {
    return steps.find((s) => s.stepOrder > after)?.stepOrder ?? null;
  }

  private async execute(step: WorkflowStep, en: { id: string; customerId: string; startedAt: Date; triggerData: Prisma.JsonValue; workflow: { goalEventType: string | null }; customer: { id: string; firstName: string; phone: string | null; marketingConsent: boolean } }, steps: WorkflowStep[]): Promise<Outcome> {
    const cfg = (step.config ?? {}) as Cfg;
    const td = ((en.triggerData ?? {}) as Cfg);
    switch (step.stepType) {
      case "WAIT": {
        const ms = Number(cfg.amount) * (UNIT_MS[cfg.unit as WaitUnit] ?? 0);
        if (!(ms > 0)) throw new Error("invalid WAIT configuration");
        return { status: "completed", result: { waitedMs: ms }, delayMs: ms };
      }
      case "SEND_WHATSAPP": {
        // Don't nudge someone who already converted while they were waiting.
        const goalAt = await this.goalReachedAt(en.workflow.goalEventType, en.customerId, en.startedAt);
        if (goalAt) {
          await this.prisma.workflowEnrollment.update({ where: { id: en.id }, data: { goalAchievedAt: goalAt } });
          return { status: "skipped", result: { reason: "goal already achieved" }, next: "end" };
        }
        const vars = await this.variables(en.customer, td);
        const tpl = await this.prisma.whatsAppTemplate.findUnique({ where: { name: String(cfg.templateId) }, select: { paramCount: true } });
        const map = (cfg.params ?? {}) as Record<string, string>;
        const count = Math.max(tpl?.paramCount ?? 0, ...Object.keys(map).map(Number).filter(Number.isFinite));
        const params = Array.from({ length: count }, (_, i) => (map[String(i + 1)] ?? "").replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, k: string) => vars[k] ?? "").trim() || "-");
        const r = await this.wa.sendTemplate(en.customerId, String(cfg.templateId), params);
        if (r.success) return { status: "completed", result: { sent: true, messageId: r.messageId, metaMessageId: r.metaMessageId } };
        // Failure/skip is logged and the enrollment carries on.
        return { status: r.skipped ? "skipped" : "failed", result: { sent: false, reason: r.error, ...(r.messageId ? { messageId: r.messageId } : {}) }, error: r.skipped ? undefined : r.error };
      }
      case "ADD_TO_SEGMENT": {
        const segmentId = String(cfg.segmentId);
        await this.prisma.customerSegmentMembership.upsert({ where: { customerId_segmentId: { customerId: en.customerId, segmentId } }, create: { customerId: en.customerId, segmentId }, update: { isActive: true, exitedAt: null } });
        return { status: "completed", result: { segmentId } };
      }
      case "REMOVE_FROM_SEGMENT": {
        const segmentId = String(cfg.segmentId);
        const { count } = await this.prisma.customerSegmentMembership.deleteMany({ where: { customerId: en.customerId, segmentId } });
        return { status: "completed", result: { segmentId, removed: count } };
      }
      case "CONDITION": {
        const actual = await this.fieldValue(String(cfg.field), en.customer, td);
        const branch = this.compare(actual, String(cfg.operator), cfg.value);
        const target = Number(branch ? cfg.trueNextStepOrder : cfg.falseNextStepOrder);
        return { status: "completed", result: { branch, field: cfg.field, actual: actual as never }, next: steps.some((s) => s.stepOrder === target) ? target : "end" };
      }
      case "END": return { status: "completed", result: {} };
    }
  }

  private compare(actual: unknown, op: string, expected: unknown): boolean {
    if (op === "includes") return Array.isArray(actual) ? actual.includes(expected) : String(actual ?? "").includes(String(expected));
    if (op === "eq") return typeof actual === "boolean" ? actual === (expected === true || expected === "true") : String(actual) === String(expected);
    const a = Number(actual), b = Number(expected);
    if (Number.isNaN(a) || Number.isNaN(b)) return false;
    return op === "gt" ? a > b : op === "lt" ? a < b : op === "gte" ? a >= b : op === "lte" ? a <= b : false;
  }

  private async fieldValue(field: string, customer: { id: string; marketingConsent: boolean }, td: Cfg): Promise<unknown> {
    switch (field) {
      case "customer.marketingConsent": return customer.marketingConsent;
      case "triggerData.cartValue": return Number(td.cartValue ?? 0);
      case "customer.totalOrders":
      case "customer.lifetimeValue": {
        const a = await this.prisma.order.aggregate({ where: { customerId: customer.id, status: { in: ["CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED"] } }, _count: { _all: true }, _sum: { totalAmount: true } });
        return field === "customer.totalOrders" ? a._count._all : Number(a._sum.totalAmount ?? 0);
      }
      default: return undefined;
    }
  }

  private async variables(customer: { firstName: string; phone: string | null }, td: Cfg): Promise<Record<string, string>> {
    const shop = (await this.prisma.settings.findUnique({ where: { key: "general.storefront_url" }, select: { value: true } }))?.value?.trim().replace(/\/+$/, "") ?? "";
    const num = (v: unknown) => (v === undefined || v === null || v === "" || Number.isNaN(Number(v)) ? "" : inr(Number(v)));
    const coupon = (td.couponCode as string | undefined) ?? ((td.coupon as { code?: string } | undefined)?.code ?? "");
    return {
      "customer.firstName": customer.firstName, "customer.phone": customer.phone ?? "",
      "order.number": String(td.orderNumber ?? ""), "order.total": num(td.orderTotal),
      "cart.total": num(td.cartValue), "cart.url": shop ? `${shop}/cart` : "", "coupon.code": coupon, shopUrl: shop,
    };
  }

  /** When (if ever) the workflow's goal happened for this customer after enrollment. PURCHASE is detected from real orders, not just analytics. */
  private async goalReachedAt(goal: string | null, customerId: string, since: Date): Promise<Date | null> {
    if (!goal) return null;
    if (goal === "PURCHASE") {
      const o = await this.prisma.order.findFirst({ where: { customerId, createdAt: { gte: since }, status: { notIn: ["CANCELLED"] } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
      if (o) return o.createdAt;
    }
    if ((Object.values(VisitorEventType) as string[]).includes(goal)) {
      const ev = await this.prisma.visitorEvent.findFirst({ where: { customerId, eventType: goal as VisitorEventType, createdAt: { gte: since } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
      if (ev) return ev.createdAt;
    }
    return null;
  }

  private async finish(id: string, status: "EXITED" | "COMPLETED", log?: { stepOrder: number; stepType: "END"; status: string; result?: Record<string, unknown> }) {
    await this.prisma.workflowEnrollment.update({ where: { id }, data: { status, completedAt: new Date() } });
    if (log) await this.prisma.workflowStepLog.create({ data: { enrollmentId: id, stepOrder: log.stepOrder, stepType: log.stepType, status: log.status, result: log.result ? toJson(log.result) : Prisma.JsonNull } });
  }

  private async complete(id: string, goal: string | null, customerId: string, startedAt: Date) {
    const at = await this.goalReachedAt(goal, customerId, startedAt);
    await this.prisma.workflowEnrollment.update({ where: { id }, data: { status: "COMPLETED", completedAt: new Date(), ...(at ? { goalAchievedAt: at } : {}) } });
  }
}
