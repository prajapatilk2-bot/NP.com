import type { PrismaClient } from "@nutropact/database";
import { z } from "zod";
import type { CodConfig, DeliveryConfig, MethodCode, OnlineConfig, PartialCodConfig, TaxConfig } from "./pricing.engine";

const paise = z.number().int().min(0).max(100_000_000);
const bp = z.number().int().min(0).max(10_000);

export const CodConfigSchema = z.object({
  feeType: z.enum(["FLAT", "PERCENT"]).default("FLAT"),
  feeFlatPaise: paise.default(0),
  feePercentBp: bp.default(0),
  feeMinPaise: paise.nullable().default(null),
  feeMaxPaise: paise.nullable().default(null),
  dailyCapPerCustomer: z.number().int().min(1).max(100).nullable().default(null),
  feeLabel: z.string().trim().min(1).max(60).default("COD handling fee"),
});

export const PartialCodConfigSchema = z.object({
  advanceType: z.enum(["FLAT", "PERCENT"]).default("FLAT"),
  advanceFlatPaise: paise.default(9900),
  advancePercentBp: bp.default(1000),
  rounding: z.enum(["NONE", "UP_TO_RUPEE", "UP_TO_TEN", "UP_TO_HUNDRED"]).default("NONE"),
  applyCodFee: z.boolean().default(false),
  refundAdvanceOnCancel: z.enum(["REFUND", "FORFEIT"]).default("REFUND"),
  refundAdvanceOnRto: z.enum(["REFUND", "FORFEIT"]).default("FORFEIT"),
});

export const OnlineConfigSchema = z.object({
  prepaidDiscountType: z.enum(["NONE", "PERCENT", "FLAT"]).default("NONE"),
  prepaidDiscountPercentBp: bp.default(0),
  prepaidDiscountFlatPaise: paise.default(0),
  prepaidDiscountMaxPaise: paise.nullable().default(null),
});

export const DeliveryConfigSchema = z.object({
  mode: z.enum(["FREE", "FLAT", "FREE_ABOVE", "WEIGHT_SLABS"]).default("FREE"),
  flatPaise: paise.default(0),
  freeAbovePaise: paise.nullable().default(null),
  weightSlabs: z.array(z.object({ upToGrams: z.number().int().min(1).max(1_000_000), chargePaise: paise })).max(50).default([]),
  useZones: z.boolean().default(false),
  express: z.object({ enabled: z.boolean().default(false), extraPaise: paise.default(0), etaText: z.string().trim().max(80).default("Express delivery") }).default({ enabled: false, extraPaise: 0, etaText: "Express delivery" }),
  defaultEtaText: z.string().trim().max(80).default("Delivered in 3-5 days"),
});

/** Parse stored JSON leniently: invalid or missing fields fall back to defaults so a bad save can never break checkout. */
function lenient<T>(schema: z.ZodType<T>, raw: unknown): T {
  const r = schema.safeParse(raw ?? {});
  if (r.success) return r.data;
  const fallback = schema.parse({});
  // keep every individually valid field
  if (raw && typeof raw === "object") {
    const merged: Record<string, unknown> = { ...(fallback as Record<string, unknown>) };
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const one = schema.safeParse({ ...merged, [k]: v });
      if (one.success) merged[k] = v;
    }
    return schema.parse(merged);
  }
  return fallback;
}

export const parseCod = (raw: unknown): CodConfig => lenient(CodConfigSchema, raw);
export const parsePartial = (raw: unknown): PartialCodConfig => lenient(PartialCodConfigSchema, raw);
export const parseOnline = (raw: unknown): OnlineConfig => lenient(OnlineConfigSchema, raw);
export const parseDelivery = (raw: unknown): DeliveryConfig => lenient(DeliveryConfigSchema, raw);

/** Strict validation for admin writes: the exact schema for the method's config. */
export function configSchemaFor(code: MethodCode): z.ZodTypeAny {
  if (code === "COD") return CodConfigSchema;
  if (code === "PARTIAL_COD") return PartialCodConfigSchema;
  if (code === "ONLINE") return OnlineConfigSchema;
  return z.object({}).passthrough();
}

export function parseTax(settings: Record<string, string | undefined>): TaxConfig {
  const rate = Number(settings["tax.default_tax_rate"]);
  const rounding = settings["tax.round_tax"];
  return {
    enabled: settings["tax.tax_enabled"] === "true",
    inclusive: settings["tax.prices_inclusive_of_tax"] !== "false",
    ratePercent: Number.isFinite(rate) && rate >= 0 && rate <= 100 ? rate : 18,
    onShipping: settings["tax.tax_on_shipping"] === "true",
    rounding: rounding === "FLOOR" || rounding === "CEIL" ? rounding : "ROUND",
  };
}

/** Order.paymentMethod keeps its historical values; config rows use the method codes. */
export const ORDER_METHOD_OF: Record<MethodCode, string> = { ONLINE: "PREPAID", COD: "COD", PARTIAL_COD: "PARTIAL_COD", UPI_QR: "UPI_QR", WALLET: "WALLET" };
export function methodOfOrder(orderMethod: string | undefined): MethodCode {
  if (orderMethod === "COD" || orderMethod === "PARTIAL_COD" || orderMethod === "UPI_QR" || orderMethod === "WALLET") return orderMethod;
  return "ONLINE";
}

/** Methods the storefront checkout can actually complete today (UPI QR and wallet are not built yet). */
export const CHECKOUT_METHODS: readonly MethodCode[] = ["ONLINE", "COD", "PARTIAL_COD"];

/** The partial-COD settings (advance, refund policy) straight from its row. */
export async function loadPartialConfig(prisma: Pick<PrismaClient, "paymentMethodConfig">): Promise<PartialCodConfig> {
  const row = await prisma.paymentMethodConfig.findUnique({ where: { code: "PARTIAL_COD" }, select: { config: true } });
  return parsePartial(row?.config);
}
