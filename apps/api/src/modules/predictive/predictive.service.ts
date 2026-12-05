import { InjectQueue, Process, Processor } from "@nestjs/bull";
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import type { Job, Queue } from "bull";
import { BATCH_SIZE, CONFIRMED_STATUSES, KEY_PREDICTIVE_LAST, PREDICTIVE_QUEUE, RFM_SEGMENTS, SMART_SEGMENTS } from "./predictive.constants";
import { scoreCustomer } from "./rfm";

const STALE_AFTER_MS = 23 * 3600_000;
const EMPTY_RULES = { operator: "AND", conditions: [] };

/**
 * RFM / churn / LTV scoring plus the six auto-managed smart segments.
 * One job at a time (concurrency 1). Scheduled like the recommendation compute: a check 3 minutes after startup and then hourly,
 * enqueueing only if the last run (Settings) is missing or older than 23h — stateless, so restarts and multiple instances don't pile up runs.
 */
@Injectable()
@Processor(PREDICTIVE_QUEUE)
export class PredictiveService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PredictiveService.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly prisma: PrismaClient, @InjectQueue(PREDICTIVE_QUEUE) private readonly queue: Queue) {
    this.queue.on("error", () => undefined); // a Redis hiccup must not crash the API
  }

  onModuleInit() {
    this.timers.push(setTimeout(() => void this.maybeCompute(), 3 * 60_000));
    this.timers.push(setInterval(() => void this.maybeCompute(), 3600_000));
    this.timers.forEach((t) => t.unref());
  }
  onModuleDestroy() { this.timers.forEach(clearTimeout); }

  async lastComputedAt(): Promise<Date | null> {
    const row = await this.prisma.settings.findUnique({ where: { key: KEY_PREDICTIVE_LAST }, select: { value: true } });
    const d = row ? new Date(row.value) : null;
    return d && !Number.isNaN(d.getTime()) ? d : null;
  }

  private async maybeCompute() {
    try {
      const last = await this.lastComputedAt();
      if (!last || Date.now() - last.getTime() > STALE_AFTER_MS) await this.enqueue("scheduled", `predictive-auto-${new Date().toISOString().slice(0, 13)}`);
    } catch (e) { this.logger.warn(`schedule check failed: ${(e as Error).message}`); }
  }

  /** Queue a compute job; throws 503 if the queue is unavailable. */
  async enqueue(reason: string, jobId?: string) {
    try {
      await this.queue.add("compute", { reason }, { removeOnComplete: true, removeOnFail: 20, attempts: 1, ...(jobId ? { jobId } : {}) });
      return { queued: true };
    } catch (e) {
      this.logger.warn(`could not queue predictive-compute: ${(e as Error).message}`);
      throw new ServiceUnavailableException("Could not queue the compute job; is Redis available?");
    }
  }

  @Process({ name: "compute", concurrency: 1 })
  async handle(job: Job<{ reason?: string }>): Promise<void> {
    const t0 = Date.now();
    try {
      const n = await this.computeAllCustomers();
      await this.rebuildSmartSegments();
      const now = new Date().toISOString();
      await this.prisma.settings.upsert({ where: { key: KEY_PREDICTIVE_LAST }, create: { key: KEY_PREDICTIVE_LAST, value: now }, update: { value: now } });
      this.logger.log(`predictive-compute (${job.data?.reason ?? "manual"}) scored ${n} customers in ${Date.now() - t0}ms`);
    } catch (e) {
      this.logger.error(`predictive-compute failed: ${(e as Error).message}`);
    }
  }

  /** R/F/M per customer from confirmed orders, in batches of 100, upserted onto Customer. */
  async computeAllCustomers(): Promise<number> {
    let cursor: string | undefined; let total = 0;
    const now = new Date();
    for (;;) {
      const batch = await this.prisma.customer.findMany({ select: { id: true }, orderBy: { id: "asc" }, take: BATCH_SIZE, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}) });
      if (batch.length === 0) break;
      const ids = batch.map((b) => b.id);
      const aggs = await this.prisma.order.groupBy({
        by: ["customerId"], where: { customerId: { in: ids }, status: { in: [...CONFIRMED_STATUSES] } },
        _count: { _all: true }, _sum: { totalAmount: true }, _min: { createdAt: true }, _max: { createdAt: true },
      });
      const byCustomer = new Map(aggs.map((a) => [a.customerId, a]));
      await this.prisma.$transaction(ids.map((id) => {
        const a = byCustomer.get(id);
        const scores = scoreCustomer({ orders: a?._count._all ?? 0, spend: Number(a?._sum.totalAmount ?? 0), firstOrderAt: a?._min.createdAt ?? null, lastOrderAt: a?._max.createdAt ?? null }, now);
        return this.prisma.customer.update({ where: { id }, data: { ...scores, predictiveComputedAt: now } });
      }));
      total += batch.length;
      cursor = batch[batch.length - 1]!.id;
      if (batch.length < BATCH_SIZE) break;
    }
    return total;
  }

  /** Creates the six segments if missing, then clears and re-adds their members from the stored rfmSegment. */
  async rebuildSmartSegments() {
    for (const def of SMART_SEGMENTS) {
      const existing = await this.prisma.customerSegment.findFirst({ where: { name: def.name, isAutoManaged: true, deletedAt: null }, select: { id: true } });
      const seg = existing ?? await this.prisma.customerSegment.create({ data: { name: def.name, description: def.description, rules: EMPTY_RULES, isActive: true, isAutoManaged: true } });
      const members = await this.prisma.customer.findMany({ where: { rfmSegment: def.rfm }, select: { id: true } });
      const now = new Date();
      await this.prisma.$transaction([
        this.prisma.customerSegmentMembership.deleteMany({ where: { segmentId: seg.id } }),
        ...chunk(members, 1000).map((c) => this.prisma.customerSegmentMembership.createMany({ data: c.map((m) => ({ customerId: m.id, segmentId: seg.id, joinedAt: now })), skipDuplicates: true })),
        this.prisma.customerSegment.update({ where: { id: seg.id }, data: { memberCount: members.length, lastSyncAt: now, isActive: true, lastEvaluation: { status: "auto-managed", total: members.length, finishedAt: now.toISOString() } } }),
      ]);
    }
  }

  async stats() {
    const [last, scored, low, medium, high, groups, top, segs] = await Promise.all([
      this.lastComputedAt(),
      this.prisma.customer.count({ where: { predictiveComputedAt: { not: null } } }),
      this.prisma.customer.count({ where: { churnScore: { gte: 0, lt: 34 } } }),
      this.prisma.customer.count({ where: { churnScore: { gte: 34, lt: 67 } } }),
      this.prisma.customer.count({ where: { churnScore: { gte: 67 } } }),
      this.prisma.customer.groupBy({ by: ["rfmSegment"], where: { rfmSegment: { not: null } }, _count: { _all: true }, _avg: { predictedLtv: true } }),
      this.prisma.customer.findMany({ where: { predictedLtv: { not: null } }, orderBy: [{ predictedLtv: "desc" }, { id: "asc" }], take: 10, select: { id: true, firstName: true, lastName: true, email: true, predictedLtv: true, rfmSegment: true, churnScore: true } }),
      this.prisma.customerSegment.findMany({ where: { isAutoManaged: true, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, memberCount: true, lastSyncAt: true, isAutoManaged: true } }),
    ]);
    const rfmSegmentBreakdown = Object.fromEntries(RFM_SEGMENTS.map((s) => {
      const g = groups.find((x) => x.rfmSegment === s);
      return [s, { count: g?._count._all ?? 0, avgLtv: Math.round((g?._avg.predictedLtv ?? 0) * 100) / 100 }];
    }));
    return { lastComputedAt: last, totalCustomersScored: scored, churnDistribution: { low, medium, high }, rfmSegmentBreakdown, topLtvCustomers: top, smartSegments: segs };
  }
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
