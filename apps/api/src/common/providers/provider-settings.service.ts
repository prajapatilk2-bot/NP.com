import { Global, Injectable, Logger, Module } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import { AISENSY_CAMPAIGN_KEY, PROVIDER_KEYS, envNameFor } from "./provider-keys";

const TTL_MS = 10_000;

/**
 * Reads provider credentials/selectors from the Settings table (decrypted transparently by the Prisma settings extension) with an
 * env-var fallback (CASHFREE_APP_ID …). Cached 10s; SettingsService calls invalidate() on every write so admin changes apply at once.
 * Values are only ever returned to server code — never over HTTP.
 */
@Injectable()
export class ProviderSettingsService {
  private readonly logger = new Logger(ProviderSettingsService.name);
  private cache: { at: number; byKey: Map<string, string> } | null = null;

  constructor(private readonly prisma: PrismaClient) {}

  invalidate() { this.cache = null; }

  private async load(): Promise<Map<string, string>> {
    if (this.cache && Date.now() - this.cache.at < TTL_MS) return this.cache.byKey;
    let rows: { key: string; value: string }[] = [];
    try {
      rows = await this.prisma.settings.findMany({ where: { OR: [{ key: { in: [...PROVIDER_KEYS] } }, { key: { startsWith: "whatsapp.aisensy_" } }] }, select: { key: true, value: true } });
    } catch (e) {
      this.logger.warn(`could not read provider settings: ${(e as Error).message}`);
      if (this.cache) return this.cache.byKey; // keep serving the last known values
    }
    const byKey = new Map(rows.map((r) => [r.key, r.value.trim()]));
    this.cache = { at: Date.now(), byKey };
    return byKey;
  }

  /** Setting → env fallback → "". */
  async get(key: string): Promise<string> {
    const v = (await this.load()).get(key);
    if (v) return v;
    if (AISENSY_CAMPAIGN_KEY.test(key)) return "";
    return (process.env[envNameFor(key)] ?? "").trim();
  }

  async getMany<K extends string>(keys: readonly K[]): Promise<Record<K, string>> {
    const out = {} as Record<K, string>;
    for (const k of keys) out[k] = await this.get(k);
    return out;
  }

  /** The active selector, validated against its allowed values; anything else falls back to the default. */
  async selector<T extends string>(key: string, allowed: readonly T[], fallback: T): Promise<T> {
    const v = (await this.get(key)).toLowerCase();
    return (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  }
}

@Global()
@Module({ providers: [ProviderSettingsService], exports: [ProviderSettingsService] })
export class ProvidersCoreModule {}
