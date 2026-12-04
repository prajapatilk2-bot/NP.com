import { Injectable } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";

export const WHATSAPP_KEYS = ["whatsapp.phone_number_id", "whatsapp.access_token", "whatsapp.business_account_id", "whatsapp.webhook_verify_token", "whatsapp.app_secret"] as const;
export const WHATSAPP_SECRET_KEYS = ["whatsapp.access_token", "whatsapp.webhook_verify_token", "whatsapp.app_secret"] as const;
export type WhatsAppKey = (typeof WHATSAPP_KEYS)[number];
const TTL_MS = 30_000;
const envName = (k: string) => k.toUpperCase().replace(/\./g, "_");

/** WhatsApp credentials from the Settings table (env fallback WHATSAPP_PHONE_NUMBER_ID …), cached 30s; SettingsService calls invalidate() on write. */
@Injectable()
export class WhatsAppConfigService {
  private cache: { at: number; values: Record<WhatsAppKey, string> } | null = null;
  constructor(private readonly prisma: PrismaClient) {}

  invalidate() { this.cache = null; }

  async all(): Promise<Record<WhatsAppKey, string>> {
    if (this.cache && Date.now() - this.cache.at < TTL_MS) return this.cache.values;
    let rows: { key: string; value: string }[] = [];
    try { rows = await this.prisma.settings.findMany({ where: { key: { in: [...WHATSAPP_KEYS] } }, select: { key: true, value: true } }); } catch { if (this.cache) return this.cache.values; }
    const by = new Map(rows.map((r) => [r.key, r.value.trim()]));
    const values = Object.fromEntries(WHATSAPP_KEYS.map((k) => [k, by.get(k) || (process.env[envName(k)] ?? "").trim()])) as Record<WhatsAppKey, string>;
    this.cache = { at: Date.now(), values };
    return values;
  }

  async isConfigured(): Promise<boolean> {
    const v = await this.all();
    return !!v["whatsapp.phone_number_id"] && !!v["whatsapp.access_token"];
  }
}
