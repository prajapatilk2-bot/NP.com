import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform } from "@nutropact/database";
import { GoogleSpendSyncService } from "./google-spend-sync.service";
import { MetaSpendSyncService } from "./meta-spend-sync.service";
import { PinterestSpendSyncService } from "./pinterest-spend-sync.service";
import { TiktokSpendSyncService } from "./tiktok-spend-sync.service";
import { dayStr, type SyncOutcome } from "./spend-sync.util";

const DAY = 86_400_000;
export interface PlatformResult extends Partial<SyncOutcome> { platform: AdPlatform; ok: boolean; error?: string }

/** Runs all four platform syncs. One platform failing never blocks the others and never throws. */
@Injectable()
export class AdSpendSyncService {
  private readonly logger = new Logger(AdSpendSyncService.name);
  constructor(private readonly meta: MetaSpendSyncService, private readonly google: GoogleSpendSyncService, private readonly tiktok: TiktokSpendSyncService, private readonly pinterest: PinterestSpendSyncService) {}

  async syncDate(date: Date): Promise<PlatformResult[]> {
    const jobs: [AdPlatform, () => Promise<SyncOutcome>][] = [
      [AdPlatform.META, () => this.meta.syncDate(date)], [AdPlatform.GOOGLE, () => this.google.syncDate(date)],
      [AdPlatform.TIKTOK, () => this.tiktok.syncDate(date)], [AdPlatform.PINTEREST, () => this.pinterest.syncDate(date)],
    ];
    const settled = await Promise.allSettled(jobs.map(([, run]) => run()));
    return settled.map((s, i) => {
      const platform = (jobs[i] as [AdPlatform, unknown])[0];
      if (s.status === "fulfilled") return { ...s.value, ok: true };
      const error = (s.reason as Error)?.message ?? String(s.reason);
      this.logger.error(`${platform} spend sync for ${dayStr(date)} failed: ${error}`);
      return { platform, ok: false, error };
    });
  }

  async syncLast7Days(): Promise<void> {
    const today = Date.now();
    for (let i = 1; i <= 7; i++) await this.syncDate(new Date(today - i * DAY));
  }

  syncYesterday() { return this.syncDate(new Date(Date.now() - DAY)); }
}
