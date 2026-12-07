/**
 * Promotion pricing engine — PURE (no DB). Used by BOTH the cart summary and order creation so they can never disagree.
 *
 * Order of application (spec):  flash sale  →  BOGO  →  (bundles are priced at their fixed bundle price)  →  auto-discounts  →  coupon (applied by the caller on the result).
 *   • Flash sale:  per unit, the LOWEST price among the active sales that match the product (product id, category, or whole catalogue).
 *   • BOGO:        runs on post-flash unit prices; rewards the cheapest eligible units. Never touches bundle items.
 *   • Bundles:     `bundlePrice × qty`, allocated across the bundle's items proportionally to their MRP.
 *   • Auto:        evaluated on the post-flash/BOGO/bundle amount. If ANY matching rule is EXCLUSIVE only the highest-priority EXCLUSIVE rule fires;
 *                  otherwise every matching CUMULATIVE rule stacks (total capped at the amount).
 * All money is rounded to 2 dp; allocation remainders go to the last row so sums are exact.
 */

export type DiscountKind = "PERCENTAGE" | "FIXED_AMOUNT";
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface PriceLineIn { key: string; productId: string; variantId: string; unitPrice: number; quantity: number }
export interface BundleItemIn { variantId: string; productId: string; unitPrice: number; quantity: number }
export interface BundleIn { id: string; name: string; quantity: number; bundlePrice: number; items: BundleItemIn[] }

export interface FlashRule { id: string; name: string; discountType: DiscountKind; discountValue: number; productIds: string[]; categoryIds: string[] }
export interface BogoRule {
  id: string; name: string; buyProductIds: string[]; buyQuantity: number; getProductIds: string[]; getQuantity: number;
  getDiscountType: DiscountKind; getDiscountValue: number; maxUsesPerOrder: number | null;
}
export type AutoCondition =
  | { type: "MIN_CART_VALUE"; value: number }
  | { type: "MIN_ITEM_COUNT"; value: number }
  | { type: "PRODUCT_IN_CART"; productIds: string[] }
  | { type: "CATEGORY_IN_CART"; categoryIds: string[] }
  | { type: "FIRST_ORDER" }
  | { type: "CUSTOMER_TAG"; tags: string[] };
export interface AutoRule {
  id: string; name: string; priority: number; stackingMode: "EXCLUSIVE" | "CUMULATIVE"; conditions: unknown;
  discountType: DiscountKind; discountValue: number; maximumDiscount: number | null;
}

export interface EngineInput {
  lines: PriceLineIn[];
  bundles: BundleIn[];
  /** productId → category ids (for flash-sale category scope and CATEGORY_IN_CART). */
  categoriesOf: Map<string, string[]>;
  flash: FlashRule[];
  bogo: BogoRule[];
  auto: AutoRule[];
  isFirstOrder: boolean;
  /** lower-cased customer tags (RFM segment + active segment names). */
  customerTags: string[];
}

export interface AppliedPromotion { type: "FLASH_SALE" | "BOGO" | "BUNDLE" | "AUTO_DISCOUNT"; id: string; name: string; amount: number; detail?: string }

export interface PricedLine {
  key: string; productId: string; variantId: string; quantity: number; unitPrice: number;
  flashUnitPrice: number; flashDiscount: number; flashSale?: { id: string; name: string };
  bogoDiscount: number; bogoRewards: { id: string; name: string; units: number; amount: number }[];
  autoDiscount: number;
  /** unitPrice*qty − flash − bogo − auto (before the coupon). */
  netTotal: number;
}
export interface PricedBundleItem { variantId: string; productId: string; quantity: number; unitPrice: number; mrpTotal: number; allocatedTotal: number; bundleSaving: number; autoDiscount: number; netTotal: number }
export interface PricedBundle { id: string; name: string; quantity: number; bundlePrice: number; mrpTotal: number; priceTotal: number; savings: number; autoDiscount: number; items: PricedBundleItem[] }

export interface EngineResult {
  lines: PricedLine[];
  bundles: PricedBundle[];
  /** Everything at full price (MRP): lines + bundle MRP. */
  gross: number;
  flashDiscount: number; bogoDiscount: number; bundleSavings: number; autoDiscount: number;
  /** gross − flash − bogo − bundleSavings − auto. This is what the coupon is evaluated against. */
  net: number;
  applied: AppliedPromotion[];
}

const kindAmount = (type: DiscountKind, value: number, base: number) => (type === "PERCENTAGE" ? (base * value) / 100 : Math.min(value, base));

/** Spreads `amount` over `weights`, remainder to the last non-zero row. */
export function allocate(amount: number, weights: number[]): number[] {
  const total = weights.reduce((s, w) => s + w, 0);
  if (!weights.length) return [];
  if (total <= 0 || amount <= 0) return weights.map(() => 0);
  let allocated = 0;
  return weights.map((w, i) => {
    const part = i === weights.length - 1 ? round2(amount - allocated) : round2((amount * w) / total);
    allocated = round2(allocated + part);
    return part;
  });
}

export function flashPriceFor(unit: number, rule: Pick<FlashRule, "discountType" | "discountValue">): number {
  const off = rule.discountType === "PERCENTAGE" ? (unit * rule.discountValue) / 100 : rule.discountValue;
  return Math.max(0, round2(unit - off));
}
export function flashMatches(rule: Pick<FlashRule, "productIds" | "categoryIds">, productId: string, categories: string[]): boolean {
  if (!rule.productIds.length && !rule.categoryIds.length) return true; // whole catalogue
  return rule.productIds.includes(productId) || rule.categoryIds.some((c) => categories.includes(c));
}

export function conditionsMatch(conditions: unknown, ctx: { cartValue: number; itemCount: number; productIds: Set<string>; categoryIds: Set<string>; isFirstOrder: boolean; tags: string[] }): boolean {
  if (!Array.isArray(conditions)) return false; // malformed → never fires
  for (const raw of conditions) {
    const c = raw as Record<string, unknown>;
    const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
    switch (c?.type) {
      case "MIN_CART_VALUE": if (!(ctx.cartValue >= Number(c.value))) return false; break;
      case "MIN_ITEM_COUNT": if (!(ctx.itemCount >= Number(c.value))) return false; break;
      case "PRODUCT_IN_CART": if (!strs(c.productIds).some((p) => ctx.productIds.has(p))) return false; break;
      case "CATEGORY_IN_CART": if (!strs(c.categoryIds).some((p) => ctx.categoryIds.has(p))) return false; break;
      case "FIRST_ORDER": if (!ctx.isFirstOrder) return false; break;
      case "CUSTOMER_TAG": if (!strs(c.tags).some((t) => ctx.tags.includes(t.toLowerCase()))) return false; break;
      default: return false; // unknown condition type → fail closed
    }
  }
  return true;
}

export function priceCart(input: EngineInput): EngineResult {
  const applied: AppliedPromotion[] = [];

  // ── 1. flash sales (per line, best price wins) ───────────────────────────
  const lines: PricedLine[] = input.lines.map((l) => {
    const cats = input.categoriesOf.get(l.productId) ?? [];
    let best: { rule: FlashRule; price: number } | null = null;
    for (const rule of input.flash) {
      if (!flashMatches(rule, l.productId, cats)) continue;
      const price = flashPriceFor(l.unitPrice, rule);
      if (price < l.unitPrice && (!best || price < best.price)) best = { rule, price };
    }
    const flashUnitPrice = best ? best.price : l.unitPrice;
    return {
      key: l.key, productId: l.productId, variantId: l.variantId, quantity: l.quantity, unitPrice: l.unitPrice,
      flashUnitPrice, flashDiscount: round2((l.unitPrice - flashUnitPrice) * l.quantity), ...(best ? { flashSale: { id: best.rule.id, name: best.rule.name } } : {}),
      bogoDiscount: 0, bogoRewards: [], autoDiscount: 0, netTotal: 0,
    };
  });
  const flashBySale = new Map<string, { name: string; amount: number }>();
  for (const l of lines) if (l.flashSale && l.flashDiscount > 0) flashBySale.set(l.flashSale.id, { name: l.flashSale.name, amount: round2((flashBySale.get(l.flashSale.id)?.amount ?? 0) + l.flashDiscount) });
  for (const [id, v] of flashBySale) applied.push({ type: "FLASH_SALE", id, name: v.name, amount: v.amount });

  // ── 2. BOGO (post-flash unit prices; each unit can be rewarded once) ─────
  const rewarded = lines.map(() => 0); // units already rewarded per line
  for (const rule of input.bogo) {
    if (rule.buyQuantity < 1 || rule.getQuantity < 1) continue;
    const same = rule.getProductIds.length === 0;
    const buyIdx = lines.map((l, i) => (rule.buyProductIds.includes(l.productId) ? i : -1)).filter((i) => i >= 0);
    const buyUnits = buyIdx.reduce((s, i) => s + lines[i]!.quantity - rewarded[i]!, 0);
    const getIdx = same ? buyIdx : lines.map((l, i) => (rule.getProductIds.includes(l.productId) ? i : -1)).filter((i) => i >= 0);
    const getUnits = getIdx.reduce((s, i) => s + lines[i]!.quantity - rewarded[i]!, 0);
    let uses = same ? Math.floor(buyUnits / (rule.buyQuantity + rule.getQuantity)) : Math.min(Math.floor(buyUnits / rule.buyQuantity), Math.floor(getUnits / rule.getQuantity));
    if (rule.maxUsesPerOrder != null) uses = Math.min(uses, rule.maxUsesPerOrder);
    if (uses < 1) continue;

    // cheapest eligible units first
    const pool: { i: number; price: number }[] = [];
    for (const i of getIdx) for (let u = 0; u < lines[i]!.quantity - rewarded[i]!; u++) pool.push({ i, price: lines[i]!.flashUnitPrice });
    pool.sort((a, b) => a.price - b.price);
    const rewards = pool.slice(0, uses * rule.getQuantity);
    let total = 0;
    const perLine = new Map<number, { units: number; amount: number }>();
    for (const r of rewards) {
      const amt = round2(kindAmount(rule.getDiscountType, rule.getDiscountValue, r.price));
      if (amt <= 0) continue;
      rewarded[r.i]! += 1;
      total = round2(total + amt);
      const cur = perLine.get(r.i) ?? { units: 0, amount: 0 };
      perLine.set(r.i, { units: cur.units + 1, amount: round2(cur.amount + amt) });
    }
    for (const [i, v] of perLine) {
      lines[i]!.bogoDiscount = round2(lines[i]!.bogoDiscount + v.amount);
      lines[i]!.bogoRewards.push({ id: rule.id, name: rule.name, units: v.units, amount: v.amount });
    }
    if (total > 0) applied.push({ type: "BOGO", id: rule.id, name: rule.name, amount: total, detail: `${rewards.length} item(s) discounted` });
  }

  // ── 3. bundles (fixed price, allocated by MRP) ───────────────────────────
  const bundles: PricedBundle[] = input.bundles.map((b) => {
    const mrpTotal = round2(b.items.reduce((s, it) => s + it.unitPrice * it.quantity, 0) * b.quantity);
    const priceTotal = round2(Math.min(b.bundlePrice * b.quantity, mrpTotal)); // never charge more than the items' MRP
    const weights = b.items.map((it) => it.unitPrice * it.quantity * b.quantity);
    const alloc = allocate(priceTotal, weights);
    const items: PricedBundleItem[] = b.items.map((it, idx) => {
      const mrp = round2(it.unitPrice * it.quantity * b.quantity);
      const allocatedTotal = alloc[idx] ?? 0;
      return { variantId: it.variantId, productId: it.productId, quantity: it.quantity * b.quantity, unitPrice: it.unitPrice, mrpTotal: mrp, allocatedTotal, bundleSaving: round2(mrp - allocatedTotal), autoDiscount: 0, netTotal: allocatedTotal };
    });
    return { id: b.id, name: b.name, quantity: b.quantity, bundlePrice: b.bundlePrice, mrpTotal, priceTotal, savings: round2(mrpTotal - priceTotal), autoDiscount: 0, items };
  });
  for (const b of bundles) if (b.savings > 0) applied.push({ type: "BUNDLE", id: b.id, name: b.name, amount: b.savings, detail: `${b.quantity} bundle(s)` });

  for (const l of lines) l.netTotal = round2(l.unitPrice * l.quantity - l.flashDiscount - l.bogoDiscount);

  // ── 4. auto-discounts ────────────────────────────────────────────────────
  const afterBogo = round2(lines.reduce((s, l) => s + l.netTotal, 0) + bundles.reduce((s, b) => s + b.priceTotal, 0));
  const productIds = new Set<string>([...lines.map((l) => l.productId), ...bundles.flatMap((b) => b.items.map((i) => i.productId))]);
  const categoryIds = new Set<string>([...productIds].flatMap((p) => input.categoriesOf.get(p) ?? []));
  const itemCount = lines.reduce((s, l) => s + l.quantity, 0) + bundles.reduce((s, b) => s + b.items.reduce((x, i) => x + i.quantity, 0), 0);
  const matching = input.auto
    .filter((r) => conditionsMatch(r.conditions, { cartValue: afterBogo, itemCount, productIds, categoryIds, isFirstOrder: input.isFirstOrder, tags: input.customerTags }))
    .sort((a, b) => b.priority - a.priority);
  const exclusive = matching.find((r) => r.stackingMode === "EXCLUSIVE");
  const firing = exclusive ? [exclusive] : matching.filter((r) => r.stackingMode === "CUMULATIVE");

  let autoTotal = 0;
  for (const r of firing) {
    let amt = kindAmount(r.discountType, r.discountValue, afterBogo);
    if (r.maximumDiscount != null) amt = Math.min(amt, r.maximumDiscount);
    amt = round2(Math.min(amt, round2(afterBogo - autoTotal)));
    if (amt <= 0) continue;
    autoTotal = round2(autoTotal + amt);
    applied.push({ type: "AUTO_DISCOUNT", id: r.id, name: r.name, amount: amt });
  }
  if (autoTotal > 0) {
    const rows = [...lines.map((l) => l.netTotal), ...bundles.flatMap((b) => b.items.map((i) => i.allocatedTotal))];
    const parts = allocate(autoTotal, rows);
    let k = 0;
    for (const l of lines) { l.autoDiscount = parts[k++] ?? 0; l.netTotal = round2(l.netTotal - l.autoDiscount); }
    for (const b of bundles) for (const i of b.items) { i.autoDiscount = parts[k++] ?? 0; i.netTotal = round2(i.allocatedTotal - i.autoDiscount); b.autoDiscount = round2(b.autoDiscount + i.autoDiscount); }
  }

  const gross = round2(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0) + bundles.reduce((s, b) => s + b.mrpTotal, 0));
  const flashDiscount = round2(lines.reduce((s, l) => s + l.flashDiscount, 0));
  const bogoDiscount = round2(lines.reduce((s, l) => s + l.bogoDiscount, 0));
  const bundleSavings = round2(bundles.reduce((s, b) => s + b.savings, 0));
  return { lines, bundles, gross, flashDiscount, bogoDiscount, bundleSavings, autoDiscount: autoTotal, net: round2(gross - flashDiscount - bogoDiscount - bundleSavings - autoTotal), applied };
}
