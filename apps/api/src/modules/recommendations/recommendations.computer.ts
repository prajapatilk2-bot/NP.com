import { InjectQueue, Process, Processor } from "@nestjs/bull";
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import type { Job, Queue } from "bull";
import { CacheService } from "../../common/cache/cache.service";
import { ALGO, CONFIRMED_STATUSES, GLOBAL_SOURCE, KEY_LAST_COMPUTED, MIN_SHARED_ORDERS, MIN_SHARED_SESSIONS, PER_SOURCE_CAP, RECO_QUEUE, type Algo } from "./recommendations.constants";

interface Row { sourceProductId: string; targetProductId: string; score: number }
const DAY = 86_400_000;
const MAX_ITEMS_PER_GROUP = 30; // a group (order/session) with more distinct products than this is sampled, so pair counting stays bounded
const LOOKBACK_DAYS = 180;

/**
 * Computes and stores the scores. One job at a time (concurrency 1): it is read-heavy and must never run in parallel with itself.
 * The same job also runs on a schedule: 2 minutes after startup, and nightly (a stateless interval that compares against the
 * last-computed timestamp kept in Settings, so several instances / restarts don't pile up runs).
 */
@Injectable()
@Processor(RECO_QUEUE)
export class RecommendationsComputer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RecommendationsComputer.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly prisma: PrismaClient, private readonly cache: CacheService, @InjectQueue(RECO_QUEUE) private readonly queue: Queue) {
    this.queue.on("error", () => undefined); // Redis hiccups must not crash the API; enqueue() reports its own failures
  }

  onModuleInit() {
    this.timers.push(setTimeout(() => void this.enqueue("startup"), 2 * 60_000));
    this.timers.push(setInterval(() => void this.maybeNightly(), 10 * 60_000));
    this.timers.forEach((t) => t.unref());
  }
  onModuleDestroy() { this.timers.forEach(clearTimeout); }

  /** Queue a compute job. Returns false if the queue is unavailable (never throws). */
  async enqueue(reason: string, jobId?: string): Promise<boolean> {
    try {
      await this.queue.add("compute", { reason }, { removeOnComplete: true, removeOnFail: 20, attempts: 1, ...(jobId ? { jobId } : {}) });
      return true;
    } catch (e) {
      this.logger.warn(`could not queue reco-compute: ${(e as Error).message}`);
      return false;
    }
  }

  /** Nightly: at/after 02:00 local time, if 20h+ have passed since the last run (or 36h+ as a catch-up for a server that was down at 2 AM). */
  private async maybeNightly() {
    try {
      const last = await this.lastComputedAt();
      const age = last ? Date.now() - last.getTime() : Infinity;
      const now = new Date();
      if ((now.getHours() === 2 && age >= 20 * 3600_000) || age >= 36 * 3600_000) await this.enqueue("nightly", `nightly-${now.toISOString().slice(0, 10)}`);
    } catch (e) { this.logger.warn(`nightly check failed: ${(e as Error).message}`); }
  }

  async lastComputedAt(): Promise<Date | null> {
    const row = await this.prisma.settings.findUnique({ where: { key: KEY_LAST_COMPUTED }, select: { value: true } });
    const d = row ? new Date(row.value) : null;
    return d && !Number.isNaN(d.getTime()) ? d : null;
  }

  @Process({ name: "compute", concurrency: 1 })
  async handle(job: Job<{ reason?: string }>): Promise<void> {
    const t0 = Date.now();
    try {
      const counts: Record<string, number> = {};
      for (const [algo, fn] of [[ALGO.CO_PURCHASE, () => this.coPurchase()], [ALGO.CO_VIEW, () => this.coView()], [ALGO.SAME_CATEGORY, () => this.sameCategory()], [ALGO.TRENDING, () => this.trending()]] as [Algo, () => Promise<Row[]>][]) {
        // One failing algorithm doesn't stop the others; its old scores simply stay until the next run.
        try { counts[algo] = await this.store(algo, await fn()); } catch (e) { this.logger.warn(`${algo} failed: ${(e as Error).message}`); counts[algo] = -1; }
      }
      await this.prisma.settings.upsert({ where: { key: KEY_LAST_COMPUTED }, create: { key: KEY_LAST_COMPUTED, value: new Date().toISOString() }, update: { value: new Date().toISOString() } });
      await this.bustCaches();
      this.logger.log(`reco-compute (${job.data?.reason ?? "manual"}) done in ${Date.now() - t0}ms: ${JSON.stringify(counts)}`);
    } catch (e) {
      this.logger.error(`reco-compute failed: ${(e as Error).message}`);
    }
  }

  // ── algorithms ──────────────────────────────────────────────────────────

  /** Cosine-style pair score over groups: shared / sqrt(countA * countB), symmetric, thresholded, top PER_SOURCE_CAP per source. */
  private pairScores(groups: Iterable<Set<string>>, minShared: number): Row[] {
    const count = new Map<string, number>();
    const shared = new Map<string, number>();
    for (const g of groups) {
      const items = [...g].sort().slice(0, MAX_ITEMS_PER_GROUP);
      for (const p of items) count.set(p, (count.get(p) ?? 0) + 1);
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) { const k = `${items[i]}|${items[j]}`; shared.set(k, (shared.get(k) ?? 0) + 1); }
    }
    const bySource = new Map<string, Row[]>();
    const push = (a: string, b: string, score: number) => { const l = bySource.get(a) ?? []; l.push({ sourceProductId: a, targetProductId: b, score }); bySource.set(a, l); };
    for (const [k, n] of shared) {
      if (n < minShared) continue;
      const [a, b] = k.split("|") as [string, string];
      const score = n / Math.sqrt((count.get(a) ?? 1) * (count.get(b) ?? 1));
      push(a, b, score); push(b, a, score);
    }
    return [...bySource.values()].flatMap((l) => l.sort((x, y) => y.score - x.score).slice(0, PER_SOURCE_CAP));
  }

  private async coPurchase(): Promise<Row[]> {
    const items = await this.prisma.orderItem.findMany({
      where: { order: { status: { in: [...CONFIRMED_STATUSES] }, createdAt: { gte: new Date(Date.now() - LOOKBACK_DAYS * DAY) } } },
      select: { orderId: true, productId: true },
    });
    const orders = new Map<string, Set<string>>();
    for (const i of items) (orders.get(i.orderId) ?? orders.set(i.orderId, new Set()).get(i.orderId)!).add(i.productId);
    return this.pairScores(orders.values(), MIN_SHARED_ORDERS);
  }

  private async coView(): Promise<Row[]> {
    const events = await this.prisma.visitorEvent.findMany({
      where: { eventType: "PRODUCT_VIEW", productId: { not: null }, createdAt: { gte: new Date(Date.now() - 90 * DAY) } },
      select: { sessionId: true, productId: true },
    });
    const sessions = new Map<string, Set<string>>();
    for (const e of events) if (e.productId) (sessions.get(e.sessionId) ?? sessions.set(e.sessionId, new Set()).get(e.sessionId)!).add(e.productId);
    return this.pairScores(sessions.values(), MIN_SHARED_SESSIONS);
  }

  private async salesCounts(since?: Date): Promise<Map<string, number>> {
    const rows = await this.prisma.orderItem.groupBy({ by: ["productId"], where: { order: { status: { in: [...CONFIRMED_STATUSES] }, ...(since ? { createdAt: { gte: since } } : {}) } }, _count: { _all: true } });
    return new Map(rows.map((r) => [r.productId, r._count._all]));
  }

  /** Products sharing a category, ranked by how often they sell; score = 1/(rank+1) within the category (best across shared categories). */
  private async sameCategory(): Promise<Row[]> {
    const [maps, sales] = await Promise.all([
      this.prisma.productCategoryMap.findMany({ where: { product: { isActive: true } }, select: { productId: true, categoryId: true } }),
      this.salesCounts(),
    ]);
    const byCategory = new Map<string, string[]>();
    for (const m of maps) (byCategory.get(m.categoryId) ?? byCategory.set(m.categoryId, []).get(m.categoryId)!).push(m.productId);
    const best = new Map<string, number>(); // "source|target" → score
    for (const ids of byCategory.values()) {
      const ranked = [...ids].sort((a, b) => (sales.get(b) ?? 0) - (sales.get(a) ?? 0) || a.localeCompare(b));
      ranked.forEach((target, rank) => {
        const score = 1 / (rank + 1);
        for (const source of ids) if (source !== target) { const k = `${source}|${target}`; if (score > (best.get(k) ?? 0)) best.set(k, score); }
      });
    }
    const bySource = new Map<string, Row[]>();
    for (const [k, score] of best) { const [s, t] = k.split("|") as [string, string]; (bySource.get(s) ?? bySource.set(s, []).get(s)!).push({ sourceProductId: s, targetProductId: t, score }); }
    return [...bySource.values()].flatMap((l) => l.sort((a, b) => b.score - a.score).slice(0, 10));
  }

  /** (views_7d × 0.3) + (add_to_cart_7d × 0.5) + (purchases_7d × 1.0); top 20 active products, stored under the "__global__" source. */
  private async trending(): Promise<Row[]> {
    const since = new Date(Date.now() - 7 * DAY);
    const [events, purchases] = await Promise.all([
      this.prisma.visitorEvent.groupBy({ by: ["productId", "eventType"], where: { eventType: { in: ["PRODUCT_VIEW", "ADD_TO_CART"] }, productId: { not: null }, createdAt: { gte: since } }, _count: { _all: true } }),
      this.salesCounts(since),
    ]);
    const score = new Map<string, number>();
    const add = (id: string | null, v: number) => { if (id) score.set(id, (score.get(id) ?? 0) + v); };
    for (const e of events) add(e.productId, e._count._all * (e.eventType === "ADD_TO_CART" ? 0.5 : 0.3));
    for (const [id, n] of purchases) add(id, n * 1.0);
    const ids = [...score.keys()];
    const active = new Set((await this.prisma.product.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true } })).map((p) => p.id));
    return [...score].filter(([id]) => active.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([id, s]) => ({ sourceProductId: GLOBAL_SOURCE, targetProductId: id, score: s }));
  }

  // ── storage ─────────────────────────────────────────────────────────────

  /** Upserts the new rows, then removes rows of this algorithm that this run didn't produce. Returns the row count. */
  private async store(algorithm: Algo, rows: Row[]): Promise<number> {
    const started = new Date();
    const valid = new Set((await this.prisma.product.findMany({ select: { id: true } })).map((p) => p.id));
    const clean = rows.filter((r) => r.score > 0 && valid.has(r.targetProductId) && r.sourceProductId !== r.targetProductId);
    for (let i = 0; i < clean.length; i += 200) {
      await this.prisma.$transaction(clean.slice(i, i + 200).map((r) => this.prisma.productRecommendationScore.upsert({
        where: { sourceProductId_targetProductId_algorithm: { sourceProductId: r.sourceProductId, targetProductId: r.targetProductId, algorithm } },
        create: { ...r, algorithm, computedAt: new Date() }, update: { score: r.score, computedAt: new Date() },
      })));
    }
    await this.prisma.productRecommendationScore.deleteMany({ where: { algorithm, computedAt: { lt: started } } as Prisma.ProductRecommendationScoreWhereInput });
    return clean.length;
  }

  /** Drops cached responses so fresh scores show immediately (TTL would catch up within 10 minutes anyway). */
  private async bustCaches() {
    const ids = (await this.prisma.product.findMany({ where: { isActive: true }, select: { id: true }, take: 5000 })).map((p) => p.id);
    const keys = ["reco:trending", ...ids.flatMap((id) => [`reco:similar:${id}`, `reco:boughttogether:${id}`])];
    for (let i = 0; i < keys.length; i += 500) await this.cache.del(...keys.slice(i, i + 500));
  }
}
