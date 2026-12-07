import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform, Prisma, PrismaClient } from "@nutropact/database";
import { IntegrationConfigService } from "../../integrations/integration-config.service";
import { baseUrl, dayStr, httpJson, RateLimitedError, replaceDay, SpendCurrencyService, toDec, toInt, type SpendRow, type SyncOutcome } from "./spend-sync.util";

const POLL_ATTEMPTS = 6;
const POLL_EVERY_MS = 2_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Flattens whatever shape a Pinterest report comes in (array of rows, or an object keyed by campaign id) into rows that carry CAMPAIGN_ID. */
function flatten(node: unknown, inheritedId?: string): any[] {
  if (Array.isArray(node)) return node.flatMap((n) => flatten(n, inheritedId));
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    if (o.CAMPAIGN_ID !== undefined || o.SPEND_IN_MICRO_DOLLAR !== undefined) return [{ CAMPAIGN_ID: inheritedId, ...o }];
    return Object.entries(o).flatMap(([k, v]) => flatten(v, /^\d+$/.test(k) ? k : inheritedId));
  }
  return [];
}

@Injectable()
export class PinterestSpendSyncService {
  private readonly logger = new Logger(PinterestSpendSyncService.name);
  constructor(private readonly prisma: PrismaClient, private readonly cfg: IntegrationConfigService, private readonly currency: SpendCurrencyService) {}

  async syncDate(date: Date): Promise<SyncOutcome> {
    const v = await this.cfg.all();
    const token = v["integration.pinterest_access_token"], account = v["integration.pinterest_ad_account_id"];
    if (!token || !account) { this.logger.warn("Pinterest spend sync skipped: pinterest_access_token / pinterest_ad_account_id not configured"); return { platform: AdPlatform.PINTEREST, status: "skipped", rows: 0, note: "not configured" }; }
    const day = dayStr(date), base = `${baseUrl("ROAS_PINTEREST_BASE_URL", "https://api.pinterest.com")}/v5/ad_accounts/${encodeURIComponent(account)}/reports`;
    const auth = { Authorization: `Bearer ${token}` };
    let raw: any[];
    try {
      const created = await httpJson(base, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ start_date: day, end_date: day, granularity: "DAY", level: "CAMPAIGN", columns: ["CAMPAIGN_ID", "CAMPAIGN_NAME", "SPEND_IN_MICRO_DOLLAR", "IMPRESSION_1", "CLICK_1"] }) });
      // Pinterest builds reports asynchronously (POST → token → poll → download). A response that already carries rows is used as-is.
      if (created?.token) {
        let url: string | undefined;
        for (let i = 0; i < POLL_ATTEMPTS && !url; i++) {
          const st = await httpJson(`${base}/${encodeURIComponent(created.token)}`, { headers: auth });
          if (st?.report_status === "FINISHED" && st?.url) url = st.url;
          else if (st?.report_status === "FAILED" || st?.report_status === "EXPIRED") throw new Error(`Pinterest report ${st.report_status}`);
          else await sleep(POLL_EVERY_MS);
        }
        if (!url) { this.logger.warn("Pinterest report not ready yet; the next scheduled run will retry"); return { platform: AdPlatform.PINTEREST, status: "skipped", rows: 0, note: "report not ready" }; }
        raw = flatten(await httpJson(url));
      } else raw = flatten(created?.rows ?? created?.data ?? created);
    } catch (e) {
      if (e instanceof RateLimitedError) { this.logger.warn("Pinterest spend sync rate-limited; the next scheduled run will retry"); return { platform: AdPlatform.PINTEREST, status: "rate_limited", rows: 0 }; }
      throw e;
    }
    // Rows can repeat per campaign (several DAY rows); collapse to one row per campaign.
    const byId = new Map<string, SpendRow>();
    for (const r of raw) {
      const id = r.CAMPAIGN_ID !== undefined ? String(r.CAMPAIGN_ID) : ""; if (!id) continue;
      // SPEND_IN_MICRO_DOLLAR / 1,000,000 = USD → INR via ads.usd_inr_rate (fallback 84).
      const spend = await this.currency.toInr(AdPlatform.PINTEREST, toDec(r.SPEND_IN_MICRO_DOLLAR).div(1_000_000) as Prisma.Decimal);
      const prev = byId.get(id);
      byId.set(id, prev ? { ...prev, spend: prev.spend.add(spend), impressions: prev.impressions + toInt(r.IMPRESSION_1), clicks: prev.clicks + toInt(r.CLICK_1) } : { campaignId: id, name: r.CAMPAIGN_NAME ?? null, spend, impressions: toInt(r.IMPRESSION_1), clicks: toInt(r.CLICK_1), raw: { response: r } });
    }
    return { platform: AdPlatform.PINTEREST, status: "ok", rows: await replaceDay(this.prisma, date, AdPlatform.PINTEREST, [...byId.values()]) };
  }
}
