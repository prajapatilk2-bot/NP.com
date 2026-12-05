import { InjectQueue } from "@nestjs/bull";
import { ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { OrderStatus, Prisma, PrismaClient, VisitorEventType } from "@nutropact/database";
import type { Queue } from "bull";
import { randomUUID } from "node:crypto";
import { CacheService, customer360Key } from "../../common/cache/cache.service";
import { toJson } from "../../common/utils/json.util";
import { compare, isGroupNode, validateRules, type SegmentCondition, type SegmentGroup } from "./segments.rules";

export const SEGMENT_QUEUE = "segment-evaluation";
export interface SegmentJob { segmentId: string; customerId: string; runId: string }

const DAY = 86_400_000;
const RUN_TTL = 6 * 3600;
const STALE_RUN_MS = 30 * 60_000;
const runKey = (runId: string) => `segeval:${runId}`;

/** Lazily-computed per-customer facts, so a rule with five order conditions still reads the orders once. */
class Facts {
  private orders?: Promise<{ count: number; ltv: number; lastOrderAt: Date | null }>;
  private consent?: Promise<{ marketingConsent: boolean; whatsappConsent: boolean } | null>;
  constructor(private readonly prisma: PrismaClient, readonly customerId: string) {}

  orderStats() {
    this.orders ??= this.prisma.order.findMany({ where: { customerId: this.customerId, status: { not: OrderStatus.CANCELLED } }, select: { status: true, totalAmount: true, createdAt: true } }).then((rows) => ({
      count: rows.length,
      ltv: rows.filter((o) => o.status === OrderStatus.DELIVERED).reduce((s, o) => s + Number(o.totalAmount), 0), // same definition as Customer 360
      lastOrderAt: rows.reduce<Date | null>((m, o) => (!m || o.createdAt > m ? o.createdAt : m), null),
    }));
    return this.orders;
  }

  consents() {
    this.consent ??= this.prisma.customer.findUnique({ where: { id: this.customerId }, select: { marketingConsent: true, whatsappConsent: true } });
    return this.consent;
  }
}

@Injectable()
export class SegmentEvaluationService {
  private readonly logger = new Logger(SegmentEvaluationService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly cache: CacheService,
    @InjectQueue(SEGMENT_QUEUE) private readonly queue: Queue<SegmentJob>,
  ) {}

  // ── rule evaluation ─────────────────────────────────────────────────────

  async evaluateCustomer(customerId: string, rules: SegmentGroup): Promise<boolean> {
    return this.evalGroup(new Facts(this.prisma, customerId), rules);
  }

  private async evalGroup(f: Facts, g: SegmentGroup): Promise<boolean> {
    for (const node of g.conditions) {
      const ok = isGroupNode(node) ? await this.evalGroup(f, node) : await this.evalCondition(f, node);
      if (g.operator === "AND" && !ok) return false; // short-circuit
      if (g.operator === "OR" && ok) return true;
    }
    return g.operator === "AND";
  }

  private async evalCondition(f: Facts, c: SegmentCondition): Promise<boolean> {
    const customerId = f.customerId;
    const liveOrder = { customerId, status: { not: OrderStatus.CANCELLED } } satisfies Prisma.OrderWhereInput;
    switch (c.type) {
      case "total_orders": return compare((await f.orderStats()).count, c.operator, c.value);
      case "lifetime_value": return compare((await f.orderStats()).ltv, c.operator, c.value);
      case "days_since_last_order": {
        const last = (await f.orderStats()).lastOrderAt;
        return last ? compare(Math.floor((Date.now() - last.getTime()) / DAY), c.operator, c.value) : false; // never ordered → no match
      }
      case "is_new_customer": return (await f.orderStats()).count === 0;
      case "marketing_consent": return ((await f.consents())?.marketingConsent ?? false) === c.value;
      case "whatsapp_consent": return ((await f.consents())?.whatsappConsent ?? false) === c.value;
      case "product_viewed":
        return (await this.prisma.visitorEvent.count({ where: { customerId, eventType: VisitorEventType.PRODUCT_VIEW, productId: c.productId, ...(c.withinDays ? { createdAt: { gte: new Date(Date.now() - c.withinDays * DAY) } } : {}) } })) > 0;
      case "product_purchased":
        return (await this.prisma.orderItem.count({ where: { productId: c.productId, order: liveOrder } })) > 0;
      case "category_purchased":
        return (await this.prisma.orderItem.count({ where: { product: { categoryMaps: { some: { categoryId: c.categoryId } } }, order: liveOrder } })) > 0;
      case "has_abandoned_cart": {
        if ((await this.prisma.cartItem.count({ where: { cart: { customerId } } })) === 0) return false;
        return (await this.prisma.order.count({ where: { ...liveOrder, createdAt: { gte: new Date(Date.now() - 7 * DAY) } } })) === 0;
      }
    }
  }

  /** Approximate size of a rule set from a sample of customers (never a full scan on the request path). */
  async preview(rules: unknown) {
    validateRules(rules);
    const SAMPLE = 200;
    const [totalCustomers, sample] = await Promise.all([
      this.prisma.customer.count({ where: { isActive: true } }),
      this.prisma.customer.findMany({ where: { isActive: true }, select: { id: true }, orderBy: { createdAt: "desc" }, take: SAMPLE }),
    ]);
    let matched = 0;
    for (let i = 0; i < sample.length; i += 10) {
      const results = await Promise.all(sample.slice(i, i + 10).map((c) => this.evaluateCustomer(c.id, rules).catch(() => false)));
      matched += results.filter(Boolean).length;
    }
    const exact = sample.length >= totalCustomers;
    return { sampled: sample.length, matched, totalCustomers, estimated: exact ? matched : Math.round((matched / Math.max(sample.length, 1)) * totalCustomers), exact };
  }

  // ── background full evaluation ──────────────────────────────────────────

  /** Starts a run and returns immediately; jobs are queued in the background and processed 5 at a time. */
  async startRun(segmentId: string) {
    const segment = await this.prisma.customerSegment.findFirst({ where: { id: segmentId, deletedAt: null } });
    if (!segment) throw new NotFoundException("Segment not found");
    if (segment.isAutoManaged) throw new ConflictException("Auto-managed segments are rebuilt nightly by the predictive engine and cannot be evaluated manually");
    const prev = segment.lastEvaluation as { status?: string; startedAt?: string } | null;
    if (prev?.status === "running" && prev.startedAt && Date.now() - new Date(prev.startedAt).getTime() < STALE_RUN_MS) {
      throw new ConflictException("This segment is already being evaluated");
    }
    validateRules(segment.rules);
    const total = await this.prisma.customer.count({ where: { isActive: true } });
    const runId = randomUUID();
    const base = { runId, total, processed: 0, added: 0, removed: 0, failed: 0, startedAt: new Date().toISOString() };
    await this.prisma.customerSegment.update({ where: { id: segmentId }, data: { lastEvaluation: toJson({ ...base, status: "running" }) } });
    if (total === 0) {
      await this.finalize(segmentId, runId, base);
    } else {
      await this.cache.hset(runKey(runId), { remaining: total, added: 0, removed: 0, failed: 0 }, RUN_TTL);
      void this.enqueueAll(segmentId, runId); // do not await: the HTTP response must not wait for thousands of queue writes
    }
    return { runId, status: "running" as const, total };
  }

  private async enqueueAll(segmentId: string, runId: string) {
    try {
      let cursor: string | undefined;
      for (;;) {
        const page = await this.prisma.customer.findMany({ where: { isActive: true }, select: { id: true }, orderBy: { id: "asc" }, take: 500, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}) });
        if (!page.length) break;
        await this.queue.addBulk(page.map((c) => ({ data: { segmentId, customerId: c.id, runId }, opts: { attempts: 2, backoff: { type: "fixed", delay: 1000 }, removeOnComplete: true, removeOnFail: true } })));
        cursor = page[page.length - 1]?.id;
      }
    } catch (e) {
      this.logger.error(`segment ${segmentId} run ${runId}: could not queue all customers: ${(e as Error).message}`);
      await this.prisma.customerSegment.update({ where: { id: segmentId }, data: { lastEvaluation: toJson({ runId, status: "failed", error: "Could not queue evaluation jobs", finishedAt: new Date().toISOString() }) } }).catch(() => undefined);
    }
  }

  /** Worker: evaluate ONE customer and update their membership. */
  async processCustomer(job: SegmentJob) {
    const segment = await this.prisma.customerSegment.findFirst({ where: { id: job.segmentId, deletedAt: null }, select: { rules: true } });
    if (!segment) return this.recordResult(job, { added: 0, removed: 0, failed: 0 }); // segment deleted mid-run
    const matches = await this.evaluateCustomer(job.customerId, segment.rules as unknown as SegmentGroup);
    const where = { customerId_segmentId: { customerId: job.customerId, segmentId: job.segmentId } };
    const current = await this.prisma.customerSegmentMembership.findUnique({ where });
    let added = 0, removed = 0;
    if (matches && !current?.isActive) {
      await this.prisma.customerSegmentMembership.upsert({ where, create: { customerId: job.customerId, segmentId: job.segmentId }, update: { isActive: true, exitedAt: null, joinedAt: new Date() } });
      added = 1;
    } else if (!matches && current?.isActive) {
      await this.prisma.customerSegmentMembership.update({ where, data: { isActive: false, exitedAt: new Date() } });
      removed = 1;
    }
    if (added || removed) await this.cache.del(customer360Key(job.customerId));
    await this.recordResult(job, { added, removed, failed: 0 });
  }

  /** Called when a job exhausted its retries. */
  async recordFailure(job: SegmentJob) {
    await this.recordResult(job, { added: 0, removed: 0, failed: 1 });
  }

  private async recordResult(job: SegmentJob, d: { added: number; removed: number; failed: number }) {
    const k = runKey(job.runId);
    if (d.added) await this.cache.hincr(k, "added", d.added, RUN_TTL);
    if (d.removed) await this.cache.hincr(k, "removed", d.removed, RUN_TTL);
    if (d.failed) await this.cache.hincr(k, "failed", d.failed, RUN_TTL);
    const remaining = await this.cache.hincr(k, "remaining", -1, RUN_TTL);
    if (remaining !== null && remaining <= 0) {
      const c = await this.cache.hgetall(k);
      await this.finalize(job.segmentId, job.runId, { added: Number(c.added ?? 0), removed: Number(c.removed ?? 0), failed: Number(c.failed ?? 0) });
    }
  }

  private async finalize(segmentId: string, runId: string, r: { added?: number; removed?: number; failed?: number; total?: number; startedAt?: string }) {
    const memberCount = await this.prisma.customerSegmentMembership.count({ where: { segmentId, isActive: true } });
    const now = new Date();
    const prev = await this.prisma.customerSegment.findUnique({ where: { id: segmentId }, select: { lastEvaluation: true } });
    const startedAt = r.startedAt ?? (prev?.lastEvaluation as { startedAt?: string } | null)?.startedAt;
    await this.prisma.customerSegment.updateMany({
      where: { id: segmentId },
      data: { memberCount, lastSyncAt: now, lastEvaluation: toJson({ runId, status: "completed", added: r.added ?? 0, removed: r.removed ?? 0, failed: r.failed ?? 0, total: memberCount, startedAt, finishedAt: now.toISOString() }) },
    });
  }
}
