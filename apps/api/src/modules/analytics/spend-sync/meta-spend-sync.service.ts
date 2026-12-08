import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform, PrismaClient } from "@nutropact/database";
import { META_GRAPH_VERSION } from "../../integrations/integrations.constants";
import { IntegrationConfigService } from "../../integrations/integration-config.service";
import { baseUrl, dayStr, httpJson, replaceDay, SpendCurrencyService, toDec, toInt, type SpendRow, type SyncOutcome } from "./spend-sync.util";
import { RateLimitedError } from "./spend-sync.util";

const META_RATE_CODES = new Set([4, 17, 32, 613]); // app / account / page / custom-call rate limits
const MAX_PAGES = 20;

@Injectable()
export class MetaSpendSyncService {
  private readonly logger = new Logger(MetaSpendSyncService.name);
  constructor(private readonly prisma: PrismaClient, private readonly cfg: IntegrationConfigService, private readonly currency: SpendCurrencyService) {}

  async syncDate(date: Date): Promise<SyncOutcome> {
    const v = await this.cfg.all();
    const token = v["integration.meta_access_token"], account = v["integration.meta_ad_account_id"].replace(/^act_/i, "");
    if (!token || !account) { this.logger.warn("Meta spend sync skipped: meta_access_token / meta_ad_account_id not configured"); return { platform: AdPlatform.META, status: "skipped", rows: 0, note: "not configured" }; }
    const day = dayStr(date), base = baseUrl("ROAS_META_BASE_URL", "https://graph.facebook.com");
    const rows: SpendRow[] = [];
    try {
      let after: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const qs = new URLSearchParams({ level: "campaign", fields: "campaign_id,campaign_name,spend,impressions,clicks,account_currency", time_range: JSON.stringify({ since: day, until: day }), limit: "500", access_token: token, ...(after ? { after } : {}) });
        const json = await httpJson(`${base}/${META_GRAPH_VERSION}/act_${account}/insights?${qs}`, {}, (s, j) => META_RATE_CODES.has(Number(j?.error?.code)));
        for (const r of (json?.data ?? []) as any[]) {
          if (!r?.campaign_id) continue;
          rows.push({ campaignId: String(r.campaign_id), name: r.campaign_name ?? null, spend: await this.currency.toInr(AdPlatform.META, toDec(r.spend), r.account_currency), impressions: toInt(r.impressions), clicks: toInt(r.clicks), raw: { response: r } });
        }
        after = json?.paging?.next ? json?.paging?.cursors?.after : undefined;
        if (!after) break;
      }
    } catch (e) {
      if (e instanceof RateLimitedError) { this.logger.warn("Meta spend sync rate-limited; the next scheduled run will retry"); return { platform: AdPlatform.META, status: "rate_limited", rows: 0 }; }
      throw e; // a failed call must NOT wipe the day's existing rows
    }
    return { platform: AdPlatform.META, status: "ok", rows: await replaceDay(this.prisma, date, AdPlatform.META, rows) };
  }
}
