/**
 * Checkout pricing arithmetic. Pure functions, no I/O, so every rule is unit-tested (pricing.engine.spec.ts).
 * All money is INTEGER PAISE; percentages are BASIS POINTS (100 bp = 1%). Each component is rounded exactly once.
 */

export type MethodCode = "ONLINE" | "COD" | "PARTIAL_COD" | "UPI_QR" | "WALLET";
export type DeliverySpeed = "STANDARD" | "EXPRESS";
export type Rounding = "ROUND" | "FLOOR" | "CEIL";

export interface CodConfig {
  feeType: "FLAT" | "PERCENT";
  feeFlatPaise: number;
  feePercentBp: number;
  feeMinPaise: number | null;
  feeMaxPaise: number | null;
  dailyCapPerCustomer: number | null;
  feeLabel: string;
}

export interface PartialCodConfig {
  advanceType: "FLAT" | "PERCENT";
  advanceFlatPaise: number;
  advancePercentBp: number;
  /** Round the advance UP to the next whole rupee / ₹10 / ₹100 (or not at all). */
  rounding: "NONE" | "UP_TO_RUPEE" | "UP_TO_TEN" | "UP_TO_HUNDRED";
  applyCodFee: boolean;
  refundAdvanceOnCancel: "REFUND" | "FORFEIT";
  refundAdvanceOnRto: "REFUND" | "FORFEIT";
}

export interface OnlineConfig {
  prepaidDiscountType: "NONE" | "PERCENT" | "FLAT";
  prepaidDiscountPercentBp: number;
  prepaidDiscountFlatPaise: number;
  prepaidDiscountMaxPaise: number | null;
}

export interface WeightSlab { upToGrams: number; chargePaise: number }

export interface DeliveryConfig {
  mode: "FREE" | "FLAT" | "FREE_ABOVE" | "WEIGHT_SLABS";
  flatPaise: number;
  freeAbovePaise: number | null;
  weightSlabs: WeightSlab[];
  useZones: boolean;
  express: { enabled: boolean; extraPaise: number; etaText: string };
  defaultEtaText: string;
}

export interface ZoneRule {
  id: string;
  name: string;
  standardChargePaise: number | null;
  expressChargePaise: number | null;
  freeAbovePaise: number | null;
  etaText: string | null;
  expressEtaText: string | null;
  codAvailable: boolean;
}

export interface TaxConfig { enabled: boolean; inclusive: boolean; ratePercent: number; onShipping: boolean; rounding: Rounding }

// ── primitives ───────────────────────────────────────────────────────────────

const roundBy = (x: number, r: Rounding) => (r === "FLOOR" ? Math.floor(x) : r === "CEIL" ? Math.ceil(x) : Math.round(x));

/** Rupees (number or decimal string from the DB) → integer paise, rounded half away from zero once. */
export function toPaise(rupees: number | string): number {
  const n = typeof rupees === "string" ? Number(rupees) : rupees;
  if (!Number.isFinite(n)) return 0;
  return Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-9);
}

export const toRupees = (paise: number) => paise / 100;

/** amount × bp / 10000, rounded once. */
export const percentOf = (amountPaise: number, bp: number, rounding: Rounding = "ROUND") => roundBy((amountPaise * bp) / 10_000, rounding);

const clamp = (n: number, min: number | null, max: number | null) => Math.max(min ?? -Infinity, Math.min(max ?? Infinity, n));

// ── delivery ─────────────────────────────────────────────────────────────────

export interface DeliveryInput {
  config: DeliveryConfig;
  zone: ZoneRule | null;
  /** Merchandise value after promotions + coupon, in paise. Free-delivery thresholds compare against this. */
  netPaise: number;
  weightGrams: number;
  speed: DeliverySpeed;
  freeShippingCoupon: boolean;
}

export interface DeliveryResult {
  speed: DeliverySpeed;
  chargePaise: number;
  standardChargePaise: number;
  expressAvailable: boolean;
  expressChargePaise: number | null;
  freeAbovePaise: number | null;
  /** How much more merchandise value unlocks free standard delivery (0 when already free or no threshold). */
  amountToFreePaise: number;
  etaText: string;
  zoneId: string | null;
  codAvailable: boolean;
}

function slabCharge(slabs: WeightSlab[], grams: number): number {
  if (!slabs.length) return 0;
  const sorted = [...slabs].sort((a, b) => a.upToGrams - b.upToGrams);
  return (sorted.find((s) => grams <= s.upToGrams) ?? sorted[sorted.length - 1]!).chargePaise;
}

export function deliveryCharge(i: DeliveryInput): DeliveryResult {
  const { config: c, zone } = i;
  const zoneRates = c.useZones && zone && zone.standardChargePaise !== null;

  let base: number; // standard charge before any "free" rule
  if (zoneRates) base = zone!.standardChargePaise!;
  else if (c.mode === "FREE") base = 0;
  else if (c.mode === "WEIGHT_SLABS") base = slabCharge(c.weightSlabs, i.weightGrams);
  else base = c.flatPaise; // FLAT and FREE_ABOVE

  const freeAbove = zoneRates && zone!.freeAbovePaise !== null ? zone!.freeAbovePaise
    : c.mode === "FREE_ABOVE" || c.mode === "WEIGHT_SLABS" || zoneRates ? c.freeAbovePaise : null;
  const thresholdMet = freeAbove !== null && i.netPaise >= freeAbove;
  const standard = i.freeShippingCoupon || thresholdMet ? 0 : Math.max(0, base);

  const zoneExpress = c.useZones && zone && zone.expressChargePaise !== null ? zone.expressChargePaise : null;
  const expressAvailable = zoneExpress !== null || c.express.enabled;
  const expressCharge = !expressAvailable ? null : zoneExpress !== null ? zoneExpress : standard + Math.max(0, c.express.extraPaise);
  const speed: DeliverySpeed = i.speed === "EXPRESS" && expressAvailable ? "EXPRESS" : "STANDARD";

  return {
    speed,
    chargePaise: speed === "EXPRESS" ? expressCharge! : standard,
    standardChargePaise: standard,
    expressAvailable,
    expressChargePaise: expressCharge,
    freeAbovePaise: freeAbove,
    amountToFreePaise: freeAbove !== null && !i.freeShippingCoupon && !thresholdMet && base > 0 ? freeAbove - i.netPaise : 0,
    etaText: speed === "EXPRESS" ? (zone?.expressEtaText || c.express.etaText) : (zone?.etaText || c.defaultEtaText),
    zoneId: zone?.id ?? null,
    codAvailable: zone ? zone.codAvailable : true,
  };
}

// ── per-method money ─────────────────────────────────────────────────────────

export function codFee(c: CodConfig, basePaise: number): number {
  const raw = c.feeType === "PERCENT" ? percentOf(basePaise, c.feePercentBp) : c.feeFlatPaise;
  return Math.max(0, clamp(raw, c.feeType === "PERCENT" ? c.feeMinPaise : null, c.feeType === "PERCENT" ? c.feeMaxPaise : null));
}

export function prepaidDiscount(c: OnlineConfig, netPaise: number): number {
  if (c.prepaidDiscountType === "NONE") return 0;
  const raw = c.prepaidDiscountType === "PERCENT" ? percentOf(netPaise, c.prepaidDiscountPercentBp, "FLOOR") : c.prepaidDiscountFlatPaise;
  return Math.max(0, Math.min(netPaise, clamp(raw, null, c.prepaidDiscountMaxPaise)));
}

const STEP = { NONE: 1, UP_TO_RUPEE: 100, UP_TO_TEN: 1_000, UP_TO_HUNDRED: 10_000 } as const;

/**
 * Partial-COD advance on the grand total. Null when the order is too small for an advance + balance split
 * (the advance must be at least ₹1 and leave at least ₹1 to collect on delivery).
 */
export function partialAdvance(c: PartialCodConfig, totalPaise: number): number | null {
  const raw = c.advanceType === "PERCENT" ? percentOf(totalPaise, c.advancePercentBp, "CEIL") : c.advanceFlatPaise;
  const step = STEP[c.rounding] ?? 1;
  let adv = Math.ceil(raw / step) * step;
  adv = Math.min(adv, totalPaise - 100);
  return adv >= 100 ? adv : null;
}

export function taxOn(c: TaxConfig, taxablePaise: number): { addedPaise: number; includedPaise: number } {
  if (!c.enabled || c.ratePercent <= 0 || taxablePaise <= 0) return { addedPaise: 0, includedPaise: 0 };
  if (c.inclusive) return { addedPaise: 0, includedPaise: roundBy((taxablePaise * c.ratePercent) / (100 + c.ratePercent), c.rounding) };
  return { addedPaise: roundBy((taxablePaise * c.ratePercent) / 100, c.rounding), includedPaise: 0 };
}

// ── the whole order for one payment method ──────────────────────────────────

export interface PriceInput {
  method: MethodCode;
  subtotalPaise: number;
  /** Promotions + coupon. */
  discountPaise: number;
  delivery: DeliveryResult;
  cod: CodConfig;
  partial: PartialCodConfig;
  online: OnlineConfig;
  tax: TaxConfig;
  /** NutroPact Cash applied to this order (already capped by walletAllocation). A tender, not a discount: it lowers what is payable, not the total. */
  wallet?: { cashPaise: number; promoPaise: number };
}

export interface PriceBreakdown {
  method: MethodCode;
  subtotalPaise: number;
  discountPaise: number;
  deliveryPaise: number;
  codFeePaise: number;
  prepaidDiscountPaise: number;
  walletPaise: number;
  walletCashPaise: number;
  walletPromoPaise: number;
  taxPaise: number;
  taxIncludedPaise: number;
  totalPaise: number;
  payNowPaise: number;
  dueOnDeliveryPaise: number;
  /** PARTIAL_COD only: null when the order is too small to split. */
  advancePaise: number | null;
}

export function priceFor(i: PriceInput): PriceBreakdown {
  const net = Math.max(0, i.subtotalPaise - i.discountPaise);
  const delivery = i.delivery.chargePaise;
  const fee = i.method === "COD" || (i.method === "PARTIAL_COD" && i.partial.applyCodFee) ? codFee(i.cod, net + delivery) : 0;
  // A fully wallet-paid order is a prepaid order: it gets the prepaid saving and never a COD fee.
  const prepaid = i.method === "ONLINE" || i.method === "WALLET" ? prepaidDiscount(i.online, net) : 0;
  const taxable = net - prepaid + (i.tax.onShipping ? delivery + fee : 0);
  const tax = taxOn(i.tax, taxable);
  const total = net - prepaid + delivery + fee + tax.addedPaise;

  // Wallet first (promo, then cash), never more than the total; the payment method splits whatever is left.
  const promo = Math.min(Math.max(0, i.wallet?.promoPaise ?? 0), total);
  const cash = Math.min(Math.max(0, i.wallet?.cashPaise ?? 0), total - promo);
  const wallet = promo + cash;
  const remainder = total - wallet;

  let payNow = remainder; let due = 0; let advance: number | null = null;
  if (i.method === "COD") { payNow = 0; due = remainder; }
  if (i.method === "PARTIAL_COD") {
    advance = partialAdvance(i.partial, remainder);
    payNow = advance ?? remainder;
    due = advance === null ? 0 : remainder - advance;
  }
  return {
    method: i.method, subtotalPaise: i.subtotalPaise, discountPaise: i.discountPaise, deliveryPaise: delivery, codFeePaise: fee,
    prepaidDiscountPaise: prepaid, walletPaise: wallet, walletCashPaise: cash, walletPromoPaise: promo, taxPaise: tax.addedPaise, taxIncludedPaise: tax.includedPaise,
    totalPaise: total, payNowPaise: payNow, dueOnDeliveryPaise: due, advancePaise: advance,
  };
}

// ── wallet ───────────────────────────────────────────────────────────────────

export interface WalletUsageRule {
  /** Max share of the order total payable from the CASH balance (10000 = 100%). */
  cashMaxPercentBp: number;
  /** Max share of the order total payable from the PROMO balance. */
  promoMaxPercentBp: number;
}

/**
 * How much of each wallet balance an order of `totalPaise` may use: promo first (it can expire), then cash, each within its
 * per-order % cap (rounded down), together never above the total, and never above `maxPaise` when the customer asked for less.
 */
export function walletAllocation(a: { cashPaise: number; promoPaise: number; totalPaise: number; rule: WalletUsageRule; maxPaise?: number | null }): { cashPaise: number; promoPaise: number; totalPaise: number } {
  const total = Math.max(0, a.totalPaise);
  const limit = a.maxPaise === undefined || a.maxPaise === null ? total : Math.max(0, Math.min(total, a.maxPaise));
  const promo = Math.min(Math.max(0, a.promoPaise), percentOf(total, a.rule.promoMaxPercentBp, "FLOOR"), limit);
  const cash = Math.min(Math.max(0, a.cashPaise), percentOf(total, a.rule.cashMaxPercentBp, "FLOOR"), limit - promo);
  return { cashPaise: cash, promoPaise: promo, totalPaise: cash + promo };
}

/** Top-up bonus (credited as promo): the best matching tier for the amount. */
export interface BonusTier { minPaise: number; type: "FLAT" | "PERCENT"; flatPaise: number; percentBp: number; maxPaise: number | null }
export function topupBonus(tiers: BonusTier[], amountPaise: number): number {
  let best = 0;
  for (const t of tiers) {
    if (amountPaise < t.minPaise) continue;
    const raw = t.type === "PERCENT" ? percentOf(amountPaise, t.percentBp, "FLOOR") : t.flatPaise;
    best = Math.max(best, Math.max(0, clamp(raw, null, t.maxPaise)));
  }
  return best;
}

/** Cashback on a delivered order: percent of what the customer actually paid (total minus promo wallet money), capped. */
export function cashbackFor(a: { paidPaise: number; percentBp: number; capPaise: number | null; minOrderPaise: number | null }): number {
  if (a.percentBp <= 0 || a.paidPaise <= 0) return 0;
  if (a.minOrderPaise !== null && a.paidPaise < a.minOrderPaise) return 0;
  return Math.max(0, clamp(percentOf(a.paidPaise, a.percentBp, "FLOOR"), null, a.capPaise));
}

// ── eligibility ──────────────────────────────────────────────────────────────

export interface MethodRule {
  code: MethodCode;
  isEnabled: boolean;
  minOrderPaise: number | null;
  maxOrderPaise: number | null;
  allowedPincodes: string[];
  blockedPincodes: string[];
  allowedStates: string[];
  blockedStates: string[];
  blockedSegmentIds: string[];
  excludedCategoryIds: string[];
  excludedProductIds: string[];
}

export interface EligibilityContext {
  netPaise: number;
  pincode: string | null;
  state: string | null;
  segmentIds: string[];
  productIds: string[];
  categoryIds: string[];
  zoneCodAvailable: boolean;
  /** COD + partial-COD orders this customer placed today (for the daily cap). */
  codOrdersToday: number;
}

const norm = (s: string) => s.trim().toLowerCase();

/** null = eligible; otherwise a short customer-facing reason. */
export function ineligibleReason(rule: MethodRule, ctx: EligibilityContext, cod: CodConfig): string | null {
  if (!rule.isEnabled) return "Not available";
  if (rule.minOrderPaise !== null && ctx.netPaise < rule.minOrderPaise) return `Available on orders of ₹${toRupees(rule.minOrderPaise)} or more`;
  if (rule.maxOrderPaise !== null && ctx.netPaise > rule.maxOrderPaise) return `Not available on orders above ₹${toRupees(rule.maxOrderPaise)}`;
  if (ctx.pincode) {
    if (rule.allowedPincodes.length && !rule.allowedPincodes.includes(ctx.pincode)) return "Not available for your pincode";
    if (rule.blockedPincodes.includes(ctx.pincode)) return "Not available for your pincode";
  }
  if (ctx.state) {
    if (rule.allowedStates.length && !rule.allowedStates.map(norm).includes(norm(ctx.state))) return "Not available in your state";
    if (rule.blockedStates.map(norm).includes(norm(ctx.state))) return "Not available in your state";
  }
  if (rule.blockedSegmentIds.length && ctx.segmentIds.some((s) => rule.blockedSegmentIds.includes(s))) return "Not available for your account";
  if (rule.excludedProductIds.length && ctx.productIds.some((p) => rule.excludedProductIds.includes(p))) return "Not available for an item in your cart";
  if (rule.excludedCategoryIds.length && ctx.categoryIds.some((c) => rule.excludedCategoryIds.includes(c))) return "Not available for an item in your cart";
  if ((rule.code === "COD" || rule.code === "PARTIAL_COD") && !ctx.zoneCodAvailable) return "Cash on delivery is not available for your pincode";
  if ((rule.code === "COD" || rule.code === "PARTIAL_COD") && cod.dailyCapPerCustomer !== null && ctx.codOrdersToday >= cod.dailyCapPerCustomer) {
    return "Daily cash-on-delivery limit reached";
  }
  return null;
}
