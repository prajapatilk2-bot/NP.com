import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform, PrismaClient } from "@nutropact/database";
import { IntegrationConfigService } from "../../integrations/integration-config.service";
import { baseUrl, dayStr, httpJson, RateLimitedError, replaceDay, SpendCurrencyService, toDec, toInt, type SpendRow, type SyncOutcome } from "./spend-sync.util";

const MAX_PAGES = 20;
const TIKTOK_RATE_LIMIT_CODE = 40100;

@Injectable()
export class TiktokSpendSyncService {
  private readonly logger = new Logger(TiktokSpendSyncService.name);
  constructor(private readonly prisma: PrismaClient, private readonly cfg: IntegrationConfigService, private readonly currency: SpendCurrencyService) {}

  async syncDate(date: Date): Promise<SyncOutcome> {
    const v = await this.cfg.all();
    const token = v["integration.tiktok_access_token"], advertiser = v["integration.tiktok_advertiser_id"];
    if (!token || !advertiser) { this.logger.warn("TikTok spend sync skipped: tiktok_access_token / tiktok_advertiser_id not configured"); return { platform: AdPlatform.TIKTOK, status: "skipped", rows: 0, note: "not configured" }; }
    const day = dayStr(date), rows: SpendRow[] = [];
    try {
      for (let page = 1; page <= MAX_PAGES; page++) {
        const qs = new URLSearchParams({ advertiser_id: advertiser, report_type: "BASIC", data_level: "AUCTION_CAMPAIGN", start_date: day, end_date: day, dimensions: JSON.stringify(["campaign_id"]), metrics: JSON.stringify(["campaign_name", "spend", "impressions", "clicks"]), page: String(page), page_size: "1000" });
        const json = await httpJson(`${baseUrl("ROAS_TIKTOK_BASE_URL", "https://business-api.tiktok.com")}/open_api/v1.3/report/integrated/get/?${qs}`, { headers: { "Access-Token": token } }, (s, j) => Number(j?.code) === TIKTOK_RATE_LIMIT_CODE);
        if (Number(json?.code) !== 0) throw new Error(`TikTok API error ${json?.code}: ${String(json?.message ?? "").slice(0, 200)}`);
        for (const r of (json?.data?.list ?? []) as any[]) {
          const id = r?.dimensions?.campaign_id; if (!id) continue;
          // TikTok reports in the advertiser account currency (ASSUMED INR unless ads.currency_tiktok = USD).
          rows.push({ campaignId: String(id), name: r?.metrics?.campaign_name ?? null, spend: await this.currency.toInr(AdPlatform.TIKTOK, toDec(r?.metrics?.spend)), impressions: toInt(r?.metrics?.impressions), clicks: toInt(r?.metrics?.clicks), raw: { response: r } });
        }
        if (page >= Number(json?.data?.page_info?.total_page ?? 1)) break;
      }
    } catch (e) {
      if (e instanceof RateLimitedError) { this.logger.warn("TikTok spend sync rate-limited; the next scheduled run will retry"); return { platform: AdPlatform.TIKTOK, status: "rate_limited", rows: 0 }; }
      throw e;
    }
    return { platform: AdPlatform.TIKTOK, status: "ok", rows: await replaceDay(this.prisma, date, AdPlatform.TIKTOK, rows) };
  }
}
