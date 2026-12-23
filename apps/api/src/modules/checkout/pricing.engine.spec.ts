import { describe, expect, it } from "vitest";
import {
  type CodConfig, type DeliveryConfig, type MethodRule, type OnlineConfig, type PartialCodConfig, type TaxConfig, type ZoneRule,
  cashbackFor, codFee, deliveryCharge, ineligibleReason, partialAdvance, percentOf, prepaidDiscount, priceFor, taxOn, toPaise, topupBonus, walletAllocation,
} from "./pricing.engine";

const COD: CodConfig = { feeType: "FLAT", feeFlatPaise: 4900, feePercentBp: 0, feeMinPaise: null, feeMaxPaise: null, dailyCapPerCustomer: null, feeLabel: "COD handling fee" };
const PARTIAL: PartialCodConfig = { advanceType: "PERCENT", advanceFlatPaise: 0, advancePercentBp: 2000, rounding: "NONE", applyCodFee: false, refundAdvanceOnCancel: "REFUND", refundAdvanceOnRto: "FORFEIT" };
const ONLINE: OnlineConfig = { prepaidDiscountType: "NONE", prepaidDiscountPercentBp: 0, prepaidDiscountFlatPaise: 0, prepaidDiscountMaxPaise: null };
const NO_TAX: TaxConfig = { enabled: false, inclusive: true, ratePercent: 18, onShipping: false, rounding: "ROUND" };
const DEL: DeliveryConfig = { mode: "FREE_ABOVE", flatPaise: 4900, freeAbovePaise: 99900, weightSlabs: [], useZones: false, express: { enabled: false, extraPaise: 0, etaText: "1-2 days" }, defaultEtaText: "3-5 days" };
const dl = (netPaise: number, over: Partial<Parameters<typeof deliveryCharge>[0]> = {}) =>
  deliveryCharge({ config: DEL, zone: null, netPaise, weightGrams: 500, speed: "STANDARD", freeShippingCoupon: false, ...over });

describe("money primitives", () => {
  it("converts rupees (number or Decimal string) to paise without float drift", () => {
    expect(toPaise(0.1 + 0.2)).toBe(30);
    expect(toPaise("1049.50")).toBe(104950);
    expect(toPaise(19.995)).toBe(2000);
    expect(toPaise("abc")).toBe(0);
  });
  it("percentOf rounds once, in the requested direction", () => {
    expect(percentOf(99999, 2000)).toBe(20000);
    expect(percentOf(99999, 2000, "FLOOR")).toBe(19999);
    expect(percentOf(99999, 2000, "CEIL")).toBe(20000);
    expect(percentOf(333, 3333, "CEIL")).toBe(111);
  });
});

describe("delivery", () => {
  it("free above ₹999 else flat ₹49 (threshold is inclusive)", () => {
    expect(dl(99899).chargePaise).toBe(4900);
    expect(dl(99900).chargePaise).toBe(0);
  });
  it("reports how much more unlocks free delivery", () => {
    expect(dl(80000).amountToFreePaise).toBe(19900);
    expect(dl(99900).amountToFreePaise).toBe(0);
  });
  it("a free-shipping coupon zeroes standard delivery and hides the nudge", () => {
    const r = dl(10000, { freeShippingCoupon: true });
    expect(r.chargePaise).toBe(0);
    expect(r.amountToFreePaise).toBe(0);
  });
  it("FREE and FLAT modes", () => {
    expect(deliveryCharge({ config: { ...DEL, mode: "FREE" }, zone: null, netPaise: 1, weightGrams: 0, speed: "STANDARD", freeShippingCoupon: false }).chargePaise).toBe(0);
    expect(deliveryCharge({ config: { ...DEL, mode: "FLAT" }, zone: null, netPaise: 999999, weightGrams: 0, speed: "STANDARD", freeShippingCoupon: false }).chargePaise).toBe(4900);
  });
  it("weight slabs pick the first slab that fits; heavier than the last slab uses the last", () => {
    const cfg: DeliveryConfig = { ...DEL, mode: "WEIGHT_SLABS", freeAbovePaise: null, weightSlabs: [{ upToGrams: 2000, chargePaise: 9900 }, { upToGrams: 500, chargePaise: 4900 }] };
    const at = (g: number) => deliveryCharge({ config: cfg, zone: null, netPaise: 1000, weightGrams: g, speed: "STANDARD", freeShippingCoupon: false }).chargePaise;
    expect(at(500)).toBe(4900);
    expect(at(501)).toBe(9900);
    expect(at(9000)).toBe(9900);
  });
  it("zone rates override the global rule and carry ETA, express and COD availability", () => {
    const zone: ZoneRule = { id: "z1", name: "North-East", standardChargePaise: 9900, expressChargePaise: 19900, freeAbovePaise: 149900, etaText: "6-8 days", expressEtaText: "3 days", codAvailable: false };
    const cfg = { ...DEL, useZones: true };
    const std = deliveryCharge({ config: cfg, zone, netPaise: 120000, weightGrams: 500, speed: "STANDARD", freeShippingCoupon: false });
    expect(std).toMatchObject({ chargePaise: 9900, etaText: "6-8 days", codAvailable: false, freeAbovePaise: 149900, amountToFreePaise: 29900, expressAvailable: true });
    const exp = deliveryCharge({ config: cfg, zone, netPaise: 120000, weightGrams: 500, speed: "EXPRESS", freeShippingCoupon: false });
    expect(exp).toMatchObject({ speed: "EXPRESS", chargePaise: 19900, etaText: "3 days" });
  });
  it("global express adds its extra on top of standard; unavailable express falls back to standard", () => {
    const cfg = { ...DEL, express: { enabled: true, extraPaise: 5000, etaText: "Next day" } };
    expect(deliveryCharge({ config: cfg, zone: null, netPaise: 99900, weightGrams: 0, speed: "EXPRESS", freeShippingCoupon: false }).chargePaise).toBe(5000);
    expect(deliveryCharge({ config: cfg, zone: null, netPaise: 1000, weightGrams: 0, speed: "EXPRESS", freeShippingCoupon: false }).chargePaise).toBe(9900);
    expect(dl(1000, { speed: "EXPRESS" })).toMatchObject({ speed: "STANDARD", chargePaise: 4900 });
  });
});

describe("COD fee", () => {
  it("flat fee", () => expect(codFee(COD, 123456)).toBe(4900));
  it("percent fee with min and max caps", () => {
    const pct: CodConfig = { ...COD, feeType: "PERCENT", feePercentBp: 200, feeMinPaise: 2500, feeMaxPaise: 9900 };
    expect(codFee(pct, 50000)).toBe(2500);   // 2% = ₹10 → raised to the ₹25 minimum
    expect(codFee(pct, 300000)).toBe(6000);  // 2% of ₹3000
    expect(codFee(pct, 900000)).toBe(9900);  // 2% = ₹180 → capped at ₹99
  });
});

describe("prepaid discount", () => {
  it("percent with a cap, rounded down; flat never exceeds the order", () => {
    expect(prepaidDiscount({ ...ONLINE, prepaidDiscountType: "PERCENT", prepaidDiscountPercentBp: 500, prepaidDiscountMaxPaise: 10000 }, 99999)).toBe(4999);
    expect(prepaidDiscount({ ...ONLINE, prepaidDiscountType: "PERCENT", prepaidDiscountPercentBp: 500, prepaidDiscountMaxPaise: 10000 }, 900000)).toBe(10000);
    expect(prepaidDiscount({ ...ONLINE, prepaidDiscountType: "FLAT", prepaidDiscountFlatPaise: 50000 }, 30000)).toBe(30000);
    expect(prepaidDiscount(ONLINE, 50000)).toBe(0);
  });
});

describe("partial COD advance", () => {
  it("20% of the grand total, rounded up to the paisa", () => expect(partialAdvance(PARTIAL, 104900)).toBe(20980));
  it("rounding rule: up to the next ₹10", () => expect(partialAdvance({ ...PARTIAL, rounding: "UP_TO_TEN" }, 104900)).toBe(21000));
  it("flat advance", () => expect(partialAdvance({ ...PARTIAL, advanceType: "FLAT", advanceFlatPaise: 9900 }, 50000)).toBe(9900));
  it("never the whole order: leaves at least ₹1 to collect", () => expect(partialAdvance({ ...PARTIAL, advanceType: "FLAT", advanceFlatPaise: 9900 }, 9900)).toBe(9800));
  it("too small to split → null", () => expect(partialAdvance({ ...PARTIAL, advanceType: "FLAT", advanceFlatPaise: 9900 }, 150)).toBe(null));
});

describe("tax", () => {
  it("inclusive GST is reported, not added", () => expect(taxOn({ ...NO_TAX, enabled: true }, 11800)).toEqual({ addedPaise: 0, includedPaise: 1800 }));
  it("exclusive GST is added", () => expect(taxOn({ ...NO_TAX, enabled: true, inclusive: false }, 10000)).toEqual({ addedPaise: 1800, includedPaise: 0 }));
  it("disabled → nothing", () => expect(taxOn(NO_TAX, 10000)).toEqual({ addedPaise: 0, includedPaise: 0 }));
});

describe("whole order per method (the Phase 5 'done when' numbers)", () => {
  const base = { subtotalPaise: 120000, discountPaise: 30000, cod: COD, partial: PARTIAL, online: ONLINE, tax: NO_TAX };
  it("₹900 cart: online pays ₹949 now (₹49 delivery, no COD fee)", () => {
    const p = priceFor({ ...base, method: "ONLINE", delivery: dl(90000) });
    expect(p).toMatchObject({ deliveryPaise: 4900, codFeePaise: 0, totalPaise: 94900, payNowPaise: 94900, dueOnDeliveryPaise: 0 });
  });
  it("COD adds the ₹49 handling fee and collects everything on delivery", () => {
    const p = priceFor({ ...base, method: "COD", delivery: dl(90000) });
    expect(p).toMatchObject({ codFeePaise: 4900, totalPaise: 99800, payNowPaise: 0, dueOnDeliveryPaise: 99800 });
  });
  it("partial COD: 20% advance now, the rest on delivery, sums to the total", () => {
    const p = priceFor({ ...base, method: "PARTIAL_COD", delivery: dl(90000) });
    expect(p).toMatchObject({ totalPaise: 94900, advancePaise: 18980, payNowPaise: 18980, dueOnDeliveryPaise: 75920 });
    expect(p.payNowPaise + p.dueOnDeliveryPaise).toBe(p.totalPaise);
  });
  it("above ₹999 delivery is free for every method", () => {
    for (const method of ["ONLINE", "COD", "PARTIAL_COD"] as const) {
      expect(priceFor({ ...base, subtotalPaise: 100000, discountPaise: 0, method, delivery: dl(100000) }).deliveryPaise).toBe(0);
    }
  });
  it("prepaid discount is shown as a saving and only for online", () => {
    const online: OnlineConfig = { ...ONLINE, prepaidDiscountType: "PERCENT", prepaidDiscountPercentBp: 500, prepaidDiscountMaxPaise: null };
    expect(priceFor({ ...base, online, method: "ONLINE", delivery: dl(90000) })).toMatchObject({ prepaidDiscountPaise: 4500, totalPaise: 90400 });
    expect(priceFor({ ...base, online, method: "COD", delivery: dl(90000) }).prepaidDiscountPaise).toBe(0);
  });
  it("partial COD can carry the COD fee when configured", () => {
    expect(priceFor({ ...base, partial: { ...PARTIAL, applyCodFee: true }, method: "PARTIAL_COD", delivery: dl(90000) }).codFeePaise).toBe(4900);
  });
  it("exclusive tax on shipping is added to the total", () => {
    const p = priceFor({ ...base, tax: { ...NO_TAX, enabled: true, inclusive: false, onShipping: true }, method: "ONLINE", delivery: dl(90000) });
    expect(p.taxPaise).toBe(Math.round((90000 + 4900) * 0.18));
    expect(p.totalPaise).toBe(90000 + 4900 + p.taxPaise);
  });
});

describe("eligibility", () => {
  const rule: MethodRule = { code: "COD", isEnabled: true, minOrderPaise: 19900, maxOrderPaise: 1000000, allowedPincodes: [], blockedPincodes: ["110001"], allowedStates: [], blockedStates: ["Ladakh"], blockedSegmentIds: ["seg_rto"], excludedCategoryIds: ["cat_x"], excludedProductIds: ["p_x"] };
  const ctx = { netPaise: 50000, pincode: "560001", state: "Karnataka", segmentIds: [], productIds: ["p1"], categoryIds: ["c1"], zoneCodAvailable: true, codOrdersToday: 0 };
  it("eligible", () => expect(ineligibleReason(rule, ctx, COD)).toBeNull());
  it.each([
    ["disabled", { ...rule, isEnabled: false }, ctx],
    ["below min", rule, { ...ctx, netPaise: 19899 }],
    ["above max", rule, { ...ctx, netPaise: 1000001 }],
    ["blocked pincode", rule, { ...ctx, pincode: "110001" }],
    ["not in allowed pincodes", { ...rule, allowedPincodes: ["400001"] }, ctx],
    ["blocked state (case-insensitive)", rule, { ...ctx, state: "ladakh" }],
    ["RTO-flagged segment", rule, { ...ctx, segmentIds: ["seg_rto"] }],
    ["excluded product", rule, { ...ctx, productIds: ["p1", "p_x"] }],
    ["excluded category", rule, { ...ctx, categoryIds: ["cat_x"] }],
    ["zone without COD", rule, { ...ctx, zoneCodAvailable: false }],
    ["daily cap", rule, { ...ctx, codOrdersToday: 2 }],
  ])("ineligible: %s", (_name, r, c) => {
    expect(ineligibleReason(r as MethodRule, c, { ...COD, dailyCapPerCustomer: 2 })).not.toBeNull();
  });
  it("zone COD flag does not affect online payment", () => expect(ineligibleReason({ ...rule, code: "ONLINE", blockedSegmentIds: [] }, { ...ctx, zoneCodAvailable: false }, COD)).toBeNull());
});

describe("NutroPact Cash (wallet)", () => {
  const base = { subtotalPaise: 120000, discountPaise: 30000, cod: COD, partial: PARTIAL, online: ONLINE, tax: NO_TAX };
  const RULE = { cashMaxPercentBp: 10000, promoMaxPercentBp: 2000 };

  it("allocation: promo first, capped at its % of the order (floored), then cash, never above the total", () => {
    expect(walletAllocation({ cashPaise: 50000, promoPaise: 2500, totalPaise: 74800, rule: RULE })).toEqual({ cashPaise: 50000, promoPaise: 2500, totalPaise: 52500 });
    expect(walletAllocation({ cashPaise: 0, promoPaise: 99999, totalPaise: 74801, rule: RULE })).toEqual({ cashPaise: 0, promoPaise: 14960, totalPaise: 14960 });
    expect(walletAllocation({ cashPaise: 999999, promoPaise: 999999, totalPaise: 74800, rule: RULE })).toEqual({ cashPaise: 59840, promoPaise: 14960, totalPaise: 74800 });
  });
  it("allocation honours the customer's own limit (₹300 of a ₹748 order) and the cash % cap", () => {
    expect(walletAllocation({ cashPaise: 50000, promoPaise: 2500, totalPaise: 74800, rule: RULE, maxPaise: 30000 })).toEqual({ cashPaise: 27500, promoPaise: 2500, totalPaise: 30000 });
    expect(walletAllocation({ cashPaise: 50000, promoPaise: 0, totalPaise: 74800, rule: { cashMaxPercentBp: 5000, promoMaxPercentBp: 0 } })).toEqual({ cashPaise: 37400, promoPaise: 0, totalPaise: 37400 });
    expect(walletAllocation({ cashPaise: 50000, promoPaise: 0, totalPaise: 74800, rule: RULE, maxPaise: 0 }).totalPaise).toBe(0);
    expect(walletAllocation({ cashPaise: -5, promoPaise: -5, totalPaise: 74800, rule: RULE }).totalPaise).toBe(0);
  });
  it("partial wallet + online: wallet applied after the total, the rest is paid now", () => {
    const p = priceFor({ ...base, method: "ONLINE", delivery: dl(90000), wallet: { cashPaise: 27500, promoPaise: 2500 } });
    expect(p).toMatchObject({ totalPaise: 94900, walletPaise: 30000, walletCashPaise: 27500, walletPromoPaise: 2500, payNowPaise: 64900, dueOnDeliveryPaise: 0 });
  });
  it("partial wallet + COD: the courier collects only what the wallet did not cover", () => {
    const p = priceFor({ ...base, method: "COD", delivery: dl(90000), wallet: { cashPaise: 30000, promoPaise: 0 } });
    expect(p).toMatchObject({ totalPaise: 99800, walletPaise: 30000, payNowPaise: 0, dueOnDeliveryPaise: 69800 });
  });
  it("partial wallet + partial COD: the advance is taken on the remainder", () => {
    const p = priceFor({ ...base, method: "PARTIAL_COD", delivery: dl(90000), wallet: { cashPaise: 44900, promoPaise: 0 } });
    expect(p.walletPaise).toBe(44900);
    expect(p.payNowPaise).toBe(10000); // 20% of the ₹500 left
    expect(p.walletPaise + p.payNowPaise + p.dueOnDeliveryPaise).toBe(p.totalPaise);
  });
  it("full wallet (WALLET): prepaid saving applies, nothing to pay now or on delivery", () => {
    const online: OnlineConfig = { ...ONLINE, prepaidDiscountType: "PERCENT", prepaidDiscountPercentBp: 500, prepaidDiscountMaxPaise: null };
    const p = priceFor({ ...base, online, method: "WALLET", delivery: dl(90000), wallet: { cashPaise: 90400, promoPaise: 0 } });
    expect(p).toMatchObject({ prepaidDiscountPaise: 4500, totalPaise: 90400, walletPaise: 90400, payNowPaise: 0, dueOnDeliveryPaise: 0 });
  });
  it("wallet can never exceed the total even if asked to", () => {
    const p = priceFor({ ...base, method: "ONLINE", delivery: dl(90000), wallet: { cashPaise: 999999, promoPaise: 999999 } });
    expect(p.walletPaise).toBe(p.totalPaise);
    expect(p.payNowPaise).toBe(0);
  });
  it("top-up bonus: best matching tier, percent floored and capped", () => {
    const tiers = [
      { minPaise: 50000, type: "FLAT" as const, flatPaise: 2500, percentBp: 0, maxPaise: null },
      { minPaise: 200000, type: "PERCENT" as const, flatPaise: 0, percentBp: 500, maxPaise: 15000 },
    ];
    expect(topupBonus(tiers, 49999)).toBe(0);
    expect(topupBonus(tiers, 50000)).toBe(2500);
    expect(topupBonus(tiers, 200099)).toBe(10004);
    expect(topupBonus(tiers, 1000000)).toBe(15000);
    expect(topupBonus([], 1000000)).toBe(0);
  });
  it("cashback: percent of what was paid, floored, capped, with a minimum order", () => {
    expect(cashbackFor({ paidPaise: 74800, percentBp: 500, capPaise: null, minOrderPaise: null })).toBe(3740);
    expect(cashbackFor({ paidPaise: 74899, percentBp: 500, capPaise: 3000, minOrderPaise: null })).toBe(3000);
    expect(cashbackFor({ paidPaise: 49999, percentBp: 500, capPaise: null, minOrderPaise: 50000 })).toBe(0);
    expect(cashbackFor({ paidPaise: 0, percentBp: 500, capPaise: null, minOrderPaise: null })).toBe(0);
  });
});
