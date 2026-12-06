import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform, PrismaClient } from "@nutropact/database";
import { INTEGRATION_KEYS, type IntegrationKey } from "./integrations.constants";

export type IntegrationValues = Record<IntegrationKey, string>;
const TTL_MS = 60_000;
const envName = (k: string) => k.toUpperCase().replace(/\./g, "_");

/**
 * Credentials live in the Settings table (editable from admin, no redeploy) with an env-var fallback
 * (integration.meta_pixel_id → INTEGRATION_META_PIXEL_ID). Cached in memory for 60s. Never throws: unset values are "".
 */
@Injectable()
export class IntegrationConfigService {
  private readonly logger = new Logger(IntegrationConfigService.name);
  private cache: { at: number; values: IntegrationValues } | null = null;

  constructor(private readonly prisma: PrismaClient) {}

  invalidate() { this.cache = null; }

  async all(force = false): Promise<IntegrationValues> {
    if (!force && this.cache && Date.now() - this.cache.at < TTL_MS) return this.cache.values;
    let rows: { key: string; value: string }[] = [];
    try {
      rows = await this.prisma.settings.findMany({ where: { key: { in: [...INTEGRATION_KEYS] } }, select: { key: true, value: true } });
    } catch (e) {
      this.logger.warn(`could not read integration settings: ${(e as Error).message}`);
      if (this.cache) return this.cache.values; // keep serving the last known values
    }
    const byKey = new Map(rows.map((r) => [r.key, r.value.trim()]));
    const values = Object.fromEntries(INTEGRATION_KEYS.map((k) => [k, byKey.get(k) || (process.env[envName(k)] ?? "").trim()])) as IntegrationValues;
    this.cache = { at: Date.now(), values };
    return values;
  }

  /** Required credentials per platform (server-side API). */
  async isConfigured(platform: AdPlatform, force = false): Promise<boolean> {
    const v = await this.all(force);
    switch (platform) {
      case AdPlatform.META: return !!v["integration.meta_access_token"] && !!(v["integration.meta_dataset_id"] || v["integration.meta_pixel_id"]);
      case AdPlatform.GOOGLE: return !!v["integration.google_measurement_id"] && !!v["integration.google_api_secret"];
      case AdPlatform.TIKTOK: return !!v["integration.tiktok_pixel_id"] && !!v["integration.tiktok_access_token"];
      case AdPlatform.PINTEREST: return !!v["integration.pinterest_access_token"] && !!v["integration.pinterest_ad_account_id"];
      default: return false;
    }
  }

  async anyConfigured(): Promise<boolean> {
    return (await this.isConfigured(AdPlatform.META)) || (await this.isConfigured(AdPlatform.GOOGLE)) || (await this.isConfigured(AdPlatform.TIKTOK)) || (await this.isConfigured(AdPlatform.PINTEREST));
  }

  /** Google Ads (conversion adjustments + Customer Match) needs OAuth credentials on top of the customer id and developer token. */
  async googleAdsReady(): Promise<boolean> {
    const v = await this.all();
    return !!(v["integration.google_ads_customer_id"] && v["integration.google_ads_developer_token"] && v["integration.google_ads_client_id"] && v["integration.google_ads_client_secret"] && v["integration.google_ads_refresh_token"]);
  }
}
