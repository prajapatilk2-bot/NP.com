import { InjectQueue, Process, Processor } from "@nestjs/bull";
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import type { Queue } from "bull";
import { CacheService } from "../../common/cache/cache.service";
import { MailService } from "../../common/mail/mail.service";
import { AlertCheckerService } from "./alert-checker.service";
import { ROAS_QUEUE } from "./analytics.constants";
import { aggregate } from "./metrics-aggregate";
import { MetricsComputeService } from "./metrics-compute.service";
import { AdSpendSyncService, type PlatformResult } from "./spend-sync/ad-spend-sync.service";
import { dayStr, utcDay } from "./spend-sync/spend-sync.util";

const DAY = 86_400_000;
const LOCK_TTL_S = 15 * 60;

export interface PipelineResult { date: string; locked: boolean; platforms: PlatformResult[] }

/** sync → compute (→ alerts), serialised per day so a manual "Sync now" and a scheduled run never interleave. */
@Injectable()
export class RoasPipelineService {
  private readonly logger = new Logger(RoasPipelineService.name);
  constructor(private readonly sync: AdSpendSyncService, private readonly compute: MetricsComputeService, private readonly alerts: AlertCheckerService, private readonly cache: CacheService) {}

  async run(date: Date, opts: { alerts?: boolean } = {}): Promise<PipelineResult> {
    const day = dayStr(date), lock = `roas:run:${day}`;
    if (!(await this.cache.setIfAbsent(lock, LOCK_TTL_S))) { this.logger.warn(`ROAS run for ${day} already in progress; skipped`); return { date: day, locked: true, platforms: [] }; }
    try {
      const platforms = await this.sync.syncDate(date);
      await this.compute.computeDate(date);
      if (opts.alerts) await this.alerts.checkAlerts(date);
      return { date: day, locked: false, platforms };
    } finally { await this.cache.del(lock); }
  }
}

/**
 * Schedules the recurring jobs as Bull repeatable jobs (UTC cron). Unlike an in-process @Cron they run once per schedule
 * no matter how many API instances are up — the same approach the shipping tracking poll uses. Set ROAS_SCHEDULER_DISABLED=true to turn them off.
 */
@Injectable()
export class RoasSchedulerService implements OnModuleInit {
  private readonly logger = new Logger(RoasSchedulerService.name);
  constructor(@InjectQueue(ROAS_QUEUE) private readonly queue: Queue, private readonly pipeline: RoasPipelineService, private readonly prisma: PrismaClient, private readonly mail: MailService) {
    this.queue.on("error", (e: Error) => this.logger.warn(`roas queue error: ${e.message}`));
  }

  onModuleInit() {
    if (process.env.ROAS_SCHEDULER_DISABLED === "true") return;
    const add = (name: string, cron: string) => this.queue.add(name, {}, { repeat: { cron, tz: "UTC" }, jobId: `roas-${name}`, removeOnComplete: true, removeOnFail: 20 })
      .catch((e: Error) => this.logger.warn(`could not schedule ${name}: ${e.message}`));
    void add("daily", "0 3 * * *");      // 03:00 UTC = 08:30 IST — yesterday is final
    void add("intraday", "0 */6 * * *"); // every 6 hours — today so far
    void add("weekly", "0 8 * * 1");     // Monday 08:00 UTC = 13:30 IST
  }

  async dailySpendSync() {
    const yesterday = new Date(Date.now() - DAY);
    const r = await this.pipeline.run(yesterday, { alerts: true });
    this.logger.log(`daily ROAS sync ${r.date}: ${r.locked ? "skipped (locked)" : r.platforms.map((p) => `${p.platform}=${p.ok ? `${p.status}/${p.rows}` : "FAILED"}`).join(" ")}`);
  }

  async intradaySync() { await this.pipeline.run(new Date()); } // no alert check intraday — only the daily run alerts

  async weeklyReport() {
    const end = utcDay(new Date(Date.now() - DAY)), from = new Date(end.getTime() - 6 * DAY);
    const rows = await this.prisma.marketingMetricSnapshot.findMany({ where: { date: { gte: from, lte: end }, platform: null, campaignId: null } });
    const platformRows = await this.prisma.marketingMetricSnapshot.findMany({ where: { date: { gte: from, lte: end }, platform: { not: null }, campaignId: null } });
    const to = (await this.prisma.settings.findUnique({ where: { key: "store.support_email" } }))?.value?.trim();
    if (!to) { this.logger.warn("weekly ROAS report not sent: Settings store.support_email is empty"); return; }
    const t = aggregate(rows), ad = aggregate(platformRows);
    const text = [
      `NutroPact weekly marketing summary (${dayStr(from)} to ${dayStr(end)})`, "",
      `Total revenue: ₹${t.revenue.toFixed(2)}   Ad spend: ₹${t.spend.toFixed(2)}   Orders: ${t.orders}`,
      `MER (total revenue / total ad spend): ${t.mer.toFixed(2)}x`,
      `ROAS (attributed revenue / spend): ${ad.roas.toFixed(2)}x   PoAS: ${ad.poas.toFixed(2)}x   CPA: ₹${ad.cpa.toFixed(2)}`,
    ].join("\n");
    const r = await this.mail.send(to, `Weekly MER summary: ${t.mer.toFixed(2)}x`, text);
    if (!r.ok) this.logger.warn(`weekly ROAS report not sent: ${(r as { reason?: string }).reason ?? "email not configured"}`);
  }
}

@Processor(ROAS_QUEUE)
export class RoasProcessor {
  private readonly logger = new Logger(RoasProcessor.name);
  constructor(private readonly scheduler: RoasSchedulerService) {}
  private async guard(name: string, fn: () => Promise<void>) { try { await fn(); } catch (e) { this.logger.error(`${name} failed: ${(e as Error).message}`); } }

  @Process("daily") daily() { return this.guard("daily", () => this.scheduler.dailySpendSync()); }
  @Process("intraday") intraday() { return this.guard("intraday", () => this.scheduler.intradaySync()); }
  @Process("weekly") weekly() { return this.guard("weekly", () => this.scheduler.weeklyReport()); }
}
