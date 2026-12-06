import { Injectable } from "@nestjs/common";
import { PrismaClient, ShippingProviderType } from "@nutropact/database";
import { validateUrl } from "../../common/security/ssrf.guard";
import { PROVIDER_FIELDS, SHIPPING_DEFAULTS } from "./shipping.constants";

const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Reads/writes shipping.* Settings, including provider credentials (shipping.provider.{id}.*). */
@Injectable()
export class ShippingSettingsService {
  constructor(private readonly prisma: PrismaClient) {}

  async get(key: string): Promise<string> {
    const row = await this.prisma.settings.findUnique({ where: { key } });
    return row?.value ?? SHIPPING_DEFAULTS[key] ?? "";
  }

  async set(key: string, value: string) {
    await this.prisma.settings.upsert({ where: { key }, update: { value }, create: { key, value } });
  }

  async num(key: string, fallback: number): Promise<number> {
    const n = Number(await this.get(key));
    return Number.isFinite(n) && (await this.get(key)) !== "" ? n : fallback;
  }

  /** Resolved partial-COD config for a given cart/order total. */
  async partialCodConfig(orderTotal?: number) {
    const [enabled, type, fixed, pct, label, codEnabled] = await Promise.all([
      this.get("shipping.partial_cod_enabled"), this.get("shipping.partial_cod_type"), this.get("shipping.partial_cod_fixed_amount"),
      this.get("shipping.partial_cod_percentage"), this.get("shipping.partial_cod_label"), this.get("shipping.cod_enabled"),
    ]);
    const t = type === "percentage" ? "percentage" : "fixed";
    const base = t === "percentage" ? (orderTotal ?? 0) * (Number(pct) || 0) / 100 : Number(fixed) || 0;
    let amount = money(base);
    // The token can never be the whole order (that would just be prepaid).
    if (orderTotal !== undefined && amount >= orderTotal) amount = money(Math.max(0, orderTotal - 1));
    return { enabled: enabled === "true" && amount >= 1, type: t as "fixed" | "percentage", amount, label: label.replace("{amount}", String(amount)), codEnabled: codEnabled !== "false" };
  }

  // ── provider credentials ────────────────────────────────────────────────

  async credentials(providerId: string): Promise<Record<string, string>> {
    const prefix = `shipping.provider.${providerId}.`;
    const rows = await this.prisma.settings.findMany({ where: { key: { startsWith: prefix } } });
    return Object.fromEntries(rows.map((r) => [r.key.slice(prefix.length), r.value]));
  }

  /** Blank values are ignored (write-only form: blank = unchanged). Unknown fields are rejected by the caller. */
  async saveCredentials(providerId: string, type: ShippingProviderType, fields: Record<string, string | undefined>) {
    const allowed = new Set(PROVIDER_FIELDS[type].map((f) => f.key));
    for (const [k, v] of Object.entries(fields)) {
      if (!allowed.has(k) || typeof v !== "string" || !v.trim()) continue;
      if (/url$/i.test(k)) validateUrl(v.trim()); // SSRF: custom provider URLs must be public http(s)
      await this.set(`shipping.provider.${providerId}.${k}`, v.trim());
    }
  }

  /** Never returns values: { isSet, hint (last 4 chars of secret fields only) }. */
  async maskedCredentials(providerId: string, type: ShippingProviderType) {
    const creds = await this.credentials(providerId);
    return PROVIDER_FIELDS[type].map((f) => ({ key: f.key, label: f.label, secret: f.secret, isSet: !!creds[f.key], hint: f.secret && creds[f.key] ? `••••${creds[f.key]!.slice(-4)}` : null }));
  }

  async deleteCredentials(providerId: string) {
    await this.prisma.settings.deleteMany({ where: { key: { startsWith: `shipping.provider.${providerId}.` } } });
  }
}
