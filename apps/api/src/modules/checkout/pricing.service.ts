import { Injectable } from "@nestjs/common";
import { OrderStatus, type PaymentMethodConfig, PrismaClient, WeightUnit } from "@nutropact/database";
import { matchZone } from "../shipping/zone-match";
import { CHECKOUT_METHODS, parseCod, parseDelivery, parseOnline, parsePartial, parseTax } from "./method-config";
import {
  type CodConfig, type DeliveryConfig, type DeliveryResult, type DeliverySpeed, type MethodCode, type MethodRule, type PriceBreakdown, type ZoneRule,
  deliveryCharge, ineligibleReason, priceFor, toPaise,
} from "./pricing.engine";

export const DELIVERY_CONFIG_KEY = "delivery.config";
const DEFAULT_ITEM_GRAMS = 500;
const TAX_KEYS = ["tax.tax_enabled", "tax.prices_inclusive_of_tax", "tax.default_tax_rate", "tax.tax_on_shipping", "tax.round_tax"];

/** Merchandise side of the cart, already priced by the promotions engine + coupon (rupees, as that engine works today). */
export interface MerchandiseTotals {
  subtotal: number;
  discount: number;
  freeShipping: boolean;
  /** variantId + quantity of every line (bundle lines included), for weight and eligibility. */
  lines: Array<{ productId: string; variantId: string; quantity: number }>;
}

export interface PricingRequest {
  merch: MerchandiseTotals;
  address?: { pincode?: string | null; state?: string | null } | null;
  customerId?: string | null;
  phone?: string | null;
  /** Method to price; omitted = the primary method. */
  method?: MethodCode;
  speed?: DeliverySpeed;
}

export interface QuotedMethod {
  code: MethodCode;
  label: string;
  description: string | null;
  iconUrl: string | null;
  isPrimary: boolean;
  eligible: boolean;
  reason: string | null;
  /** COD handling fee (COD; partial COD only when configured). */
  feePaise: number;
  feeLabel: string | null;
  /** Prepaid saving (online). */
  savingPaise: number;
  totalPaise: number;
  payNowPaise: number;
  dueOnDeliveryPaise: number;
}

export interface PricingResult {
  /** The method actually priced (null only when no checkout method is enabled). */
  method: MethodCode | null;
  breakdown: PriceBreakdown | null;
  delivery: DeliveryResult;
  /** Every checkout method, primary first then by sort order, each fully priced so the UI can switch without a round-trip. */
  methods: QuotedMethod[];
  currency: "INR";
}

/**
 * THE single source of truth for checkout money: cart nudge, checkout quote, order creation, the partial-COD advance and the
 * stored order breakdown all come from here. Everything is computed in integer paise (pricing.engine.ts) and rounded once.
 */
@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaClient) {}

  async deliveryConfig(): Promise<DeliveryConfig> {
    const row = await this.prisma.settings.findUnique({ where: { key: DELIVERY_CONFIG_KEY } });
    let raw: unknown = {};
    try { raw = row ? JSON.parse(row.value) : {}; } catch { raw = {}; }
    return parseDelivery(raw);
  }

  async zoneFor(pincode?: string | null, state?: string | null): Promise<ZoneRule | null> {
    if (!pincode && !state) return null;
    const zones = await this.prisma.shippingZone.findMany({ where: { isActive: true } });
    const z = matchZone(zones, pincode, state);
    return z ? { id: z.id, name: z.name, standardChargePaise: z.standardChargePaise, expressChargePaise: z.expressChargePaise, freeAbovePaise: z.freeAbovePaise, etaText: z.etaText, expressEtaText: z.expressEtaText, codAvailable: z.codAvailable } : null;
  }

  private async weightGrams(lines: MerchandiseTotals["lines"]): Promise<number> {
    if (!lines.length) return 0;
    const variants = await this.prisma.productVariant.findMany({
      where: { id: { in: [...new Set(lines.map((l) => l.variantId))] } },
      select: { id: true, weight: true, weightUnit: true, product: { select: { weightGrams: true } } },
    });
    const byId = new Map(variants.map((v) => [v.id, v]));
    const per = { [WeightUnit.G]: 1, [WeightUnit.KG]: 1000, [WeightUnit.LB]: 453.592, [WeightUnit.OZ]: 28.3495 } as const;
    return Math.round(lines.reduce((sum, l) => {
      const v = byId.get(l.variantId);
      const g = v?.weight != null ? Number(v.weight) * per[v.weightUnit] : v?.product.weightGrams ?? DEFAULT_ITEM_GRAMS;
      return sum + (g > 0 ? g : DEFAULT_ITEM_GRAMS) * l.quantity;
    }, 0));
  }

  private async taxConfig() {
    const rows = await this.prisma.settings.findMany({ where: { key: { in: TAX_KEYS } } });
    return parseTax(Object.fromEntries(rows.map((r) => [r.key, r.value])));
  }

  private async codOrdersToday(customerId?: string | null, phone?: string | null): Promise<number> {
    if (!customerId && !phone) return 0;
    // Midnight in India (UTC+5:30), as an instant.
    const now = new Date(); const ist = new Date(now.getTime() + 330 * 60_000);
    const start = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60_000);
    return this.prisma.order.count({
      where: {
        createdAt: { gte: start }, paymentMethod: { in: ["COD", "PARTIAL_COD"] }, status: { not: OrderStatus.CANCELLED },
        OR: [...(customerId ? [{ customerId }] : []), ...(phone ? [{ guestPhone: phone }] : [])],
      },
    });
  }

  private rule(m: PaymentMethodConfig): MethodRule {
    return {
      code: m.code, isEnabled: m.isEnabled, minOrderPaise: m.minOrderPaise, maxOrderPaise: m.maxOrderPaise,
      allowedPincodes: m.allowedPincodes, blockedPincodes: m.blockedPincodes, allowedStates: m.allowedStates, blockedStates: m.blockedStates,
      blockedSegmentIds: m.blockedSegmentIds, excludedCategoryIds: m.excludedCategoryIds, excludedProductIds: m.excludedProductIds,
    };
  }

  /** A one-unit line for the product page (its first active variant), so COD exclusions and weight apply to the pincode check. */
  async productLine(productId: string): Promise<MerchandiseTotals["lines"]> {
    const v = await this.prisma.productVariant.findFirst({ where: { productId, isActive: true, product: { isActive: true } }, orderBy: { price: "asc" }, select: { id: true } });
    return v ? [{ productId, variantId: v.id, quantity: 1 }] : [];
  }

  /**
   * Cart-page estimate (no address yet): standard delivery under the global rule and how much more unlocks free delivery.
   * Cheaper than calculate(): no payment methods, segments or tax.
   */
  async deliveryPreview(merch: MerchandiseTotals): Promise<Pick<DeliveryResult, "chargePaise" | "freeAbovePaise" | "amountToFreePaise" | "etaText">> {
    const [config, grams] = await Promise.all([this.deliveryConfig(), this.weightGrams(merch.lines)]);
    const subtotalPaise = toPaise(merch.subtotal);
    const netPaise = subtotalPaise - Math.min(subtotalPaise, toPaise(merch.discount));
    const d = deliveryCharge({ config, zone: null, netPaise, weightGrams: grams, speed: "STANDARD", freeShippingCoupon: merch.freeShipping });
    return { chargePaise: d.chargePaise, freeAbovePaise: d.freeAbovePaise, amountToFreePaise: d.amountToFreePaise, etaText: d.etaText };
  }

  async calculate(req: PricingRequest): Promise<PricingResult> {
    const pincode = req.address?.pincode && /^\d{6}$/.test(req.address.pincode) ? req.address.pincode : null;
    const state = req.address?.state?.trim() || null;
    const productIds = [...new Set(req.merch.lines.map((l) => l.productId))];

    const [rows, config, zone, grams, tax, segments, categories, codToday] = await Promise.all([
      this.prisma.paymentMethodConfig.findMany({ where: { code: { in: [...CHECKOUT_METHODS] } }, orderBy: { sortOrder: "asc" }, include: { iconMedia: { select: { url: true } } } }),
      this.deliveryConfig(),
      this.zoneFor(pincode, state),
      this.weightGrams(req.merch.lines),
      this.taxConfig(),
      req.customerId ? this.prisma.customerSegmentMembership.findMany({ where: { customerId: req.customerId, isActive: true }, select: { segmentId: true } }) : Promise.resolve([]),
      productIds.length ? this.prisma.productCategoryMap.findMany({ where: { productId: { in: productIds } }, select: { categoryId: true } }) : Promise.resolve([]),
      this.codOrdersToday(req.customerId, req.phone),
    ]);

    const subtotalPaise = toPaise(req.merch.subtotal);
    const discountPaise = Math.min(subtotalPaise, toPaise(req.merch.discount));
    const netPaise = subtotalPaise - discountPaise;
    const delivery = deliveryCharge({ config, zone, netPaise, weightGrams: grams, speed: req.speed ?? "STANDARD", freeShippingCoupon: req.merch.freeShipping });

    const byCode = new Map(rows.map((r) => [r.code, r]));
    const cod: CodConfig = parseCod(byCode.get("COD")?.config);
    const partial = parsePartial(byCode.get("PARTIAL_COD")?.config);
    const online = parseOnline(byCode.get("ONLINE")?.config);
    const ctx = {
      netPaise, pincode, state, segmentIds: segments.map((s) => s.segmentId), productIds,
      categoryIds: [...new Set(categories.map((c) => c.categoryId))], zoneCodAvailable: delivery.codAvailable, codOrdersToday: codToday,
    };

    const ordered = [...rows].filter((r) => r.isEnabled).sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder);
    const methods: QuotedMethod[] = ordered.map((r) => {
      const b = priceFor({ method: r.code, subtotalPaise, discountPaise, delivery, cod, partial, online, tax });
      let reason = ineligibleReason(this.rule(r), ctx, cod);
      if (!reason && r.code === "PARTIAL_COD" && b.advancePaise === null) reason = "Order is too small to split";
      return {
        code: r.code, label: r.label, description: r.description, iconUrl: r.iconMedia?.url ?? null, isPrimary: r.isPrimary,
        eligible: !reason, reason, feePaise: b.codFeePaise, feeLabel: b.codFeePaise ? cod.feeLabel : null, savingPaise: b.prepaidDiscountPaise,
        totalPaise: b.totalPaise, payNowPaise: b.payNowPaise, dueOnDeliveryPaise: b.dueOnDeliveryPaise,
      };
    });

    const method = req.method ?? methods.find((m) => m.eligible)?.code ?? methods[0]?.code ?? null;
    const breakdown = method ? priceFor({ method, subtotalPaise, discountPaise, delivery, cod, partial, online, tax }) : null;
    return { method, breakdown, delivery, methods, currency: "INR" };
  }
}
