import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform, Prisma, PrismaClient } from "@nutropact/database";
import { GOOGLE_ADS_API_VERSION } from "../../integrations/integrations.constants";
import { IntegrationConfigService } from "../../integrations/integration-config.service";
import { baseUrl, dayStr, httpJson, RateLimitedError, replaceDay, SpendCurrencyService, toDec, toInt, type SpendRow, type SyncOutcome } from "./spend-sync.util";

const MAX_PAGES = 20;

@Injectable()
export class GoogleSpendSyncService {
  private readonly logger = new Logger(GoogleSpendSyncService.name);
  constructor(private readonly prisma: PrismaClient, private readonly cfg: IntegrationConfigService, private readonly currency: SpendCurrencyService) {}

  async syncDate(date: Date): Promise<SyncOutcome> {
    const v = await this.cfg.all();
    const customer = v["integration.google_ads_customer_id"].replace(/\D/g, "");
    const dev = v["integration.google_ads_developer_token"], cid = v["integration.google_ads_client_id"], secret = v["integration.google_ads_client_secret"], refresh = v["integration.google_ads_refresh_token"];
    if (!customer || !dev || !cid || !secret || !refresh) { this.logger.warn("Google Ads spend sync skipped: Google Ads credentials not fully configured"); return { platform: AdPlatform.GOOGLE, status: "skipped", rows: 0, note: "not configured" }; }
    const day = dayStr(date), rows: SpendRow[] = [];
    try {
      // OAuth2: exchange the refresh token for a short-lived access token before every sync.
      const tok = await httpJson(`${baseUrl("ROAS_GOOGLE_OAUTH_URL", "https://oauth2.googleapis.com")}/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: cid, client_secret: secret, refresh_token: refresh, grant_type: "refresh_token" }) });
      const access = tok?.access_token as string | undefined;
      if (!access) throw new Error("Google OAuth did not return an access_token");
      const query = `SELECT campaign.id, campaign.name, metrics.cost_micros, metrics.impressions, metrics.clicks FROM campaign WHERE segments.date = '${day}'`;
      let pageToken: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const json = await httpJson(`${baseUrl("ROAS_GOOGLE_ADS_URL", "https://googleads.googleapis.com")}/${GOOGLE_ADS_API_VERSION}/customers/${customer}/googleAds:search`, {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${access}`, "developer-token": dev }, body: JSON.stringify({ query, ...(pageToken ? { pageToken } : {}) }),
        }, (s, j) => j?.error?.status === "RESOURCE_EXHAUSTED");
        for (const r of (json?.results ?? []) as any[]) {
          const id = r?.campaign?.id; if (id === undefined || id === null) continue;
          const micros = r?.metrics?.costMicros ?? r?.metrics?.cost_micros;
          // cost_micros / 1,000,000 = account currency. Converted to INR by ads.currency_google (default INR) and ads.usd_inr_rate (fallback 84).
          rows.push({ campaignId: String(id), name: r.campaign.name ?? null, spend: await this.currency.toInr(AdPlatform.GOOGLE, toDec(micros).div(1_000_000) as Prisma.Decimal), impressions: toInt(r?.metrics?.impressions), clicks: toInt(r?.metrics?.clicks), raw: { response: r } });
        }
        pageToken = json?.nextPageToken || undefined;
        if (!pageToken) break;
      }
    } catch (e) {
      if (e instanceof RateLimitedError) { this.logger.warn("Google Ads spend sync rate-limited; the next scheduled run will retry"); return { platform: AdPlatform.GOOGLE, status: "rate_limited", rows: 0 }; }
      throw e;
    }
    return { platform: AdPlatform.GOOGLE, status: "ok", rows: await replaceDay(this.prisma, date, AdPlatform.GOOGLE, rows) };
  }
}
