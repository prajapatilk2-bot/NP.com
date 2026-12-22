import { Injectable } from "@nestjs/common";
import { PrismaClient, ShippingProviderType } from "@nutropact/database";
import { validateUrl } from "../../common/security/ssrf.guard";
import { PROVIDER_FIELDS, SHIPPING_DEFAULTS } from "./shipping.constants";
import { parsePartial } from "../checkout/method-config";
import { partialAdvance, toPaise } from "../checkout/pricing.engine";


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

  /**
   * Partial-COD summary for a given cart/order total (rupees). Reads the Phase 5 payment-method rows, so it always agrees with
   * PricingService (kept for older storefront builds; new checkout uses POST /orders/quote).
   */
  async partialCodConfig(orderTotal?: number) {
    const rows = await this.prisma.paymentMethodConfig.findMany({ where: { code: { in: ["PARTIAL_COD", "COD"] } } });
    const partial = rows.find((r) => r.code === "PARTIAL_COD");
    const cod = rows.find((r) => r.code === "COD");
    const cfg = parsePartial(partial?.config);
    const totalPaise = orderTotal !== undefined ? toPaise(orderTotal) : undefined;
    const advance = totalPaise !== undefined ? partialAdvance(cfg, totalPaise) : cfg.advanceType === "FLAT" ? cfg.advanceFlatPaise : null;
    const amount = advance !== null ? advance / 100 : 0;
    const label = (partial?.description ?? "Pay ₹{amount} now, rest on delivery").replace("{amount}", String(amount));
    return { enabled: !!partial?.isEnabled && advance !== null, type: cfg.advanceType === "PERCENT" ? "percentage" as const : "fixed" as const, amount, label, codEnabled: !!cod?.isEnabled };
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
