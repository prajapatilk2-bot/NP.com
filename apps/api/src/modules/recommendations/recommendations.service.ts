import { Injectable, Logger } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import { CacheService } from "../../common/cache/cache.service";
import { ALGO, CACHE_TTL_S, CONFIRMED_STATUSES, CONTEXTS, GLOBAL_SOURCE, PERSONAL_TTL_S, RESULT_LIMIT, SETTING_DEFAULTS, type Algo, type RecoSettings } from "./recommendations.constants";

export interface RecoCard {
  id: string; name: string; slug: string; price: string | null; comparePrice: string | null; image: { url: string; altText: string | null } | null;
  /** No review system exists yet (TODO) — kept in the shape so the storefront card doesn't change when it does. */
  averageRating: number | null; reviewCount: number; algorithm: Algo; variantId: string | null;
}
type Scored = { id: string; score: number; algorithm: Algo };
const ID_RE = /^[\w-]{1,40}$/;

/** Everything here is read-only and never throws: any failure yields an empty list so a broken recommender can't break a page. */
@Injectable()
export class RecommendationsService {
  private readonly logger = new Logger(RecommendationsService.name);
  private settingsCache: { at: number; value: RecoSettings } | null = null;

  constructor(private readonly prisma: PrismaClient, private readonly cache: CacheService) {}

  // ── settings ────────────────────────────────────────────────────────────

  async settings(): Promise<RecoSettings> {
    if (this.settingsCache && Date.now() - this.settingsCache.at < 30_000) return this.settingsCache.value;
    const out = { ...SETTING_DEFAULTS } as RecoSettings;
    try {
      const rows = await this.prisma.settings.findMany({ where: { key: { in: Object.keys(SETTING_DEFAULTS) } } });
      for (const r of rows) {
        const k = r.key as keyof RecoSettings;
        if (typeof SETTING_DEFAULTS[k] === "boolean") (out[k] as boolean) = r.value === "true";
        else { const n = Number(r.value); if (Number.isFinite(n)) (out[k] as number) = n; }
      }
    } catch (e) { this.logger.warn(`settings read failed: ${(e as Error).message}`); }
    this.settingsCache = { at: Date.now(), value: out };
    return out;
  }
  invalidateSettings() { this.settingsCache = null; }

  // ── helpers ─────────────────────────────────────────────────────────────

  private async cached<T>(key: string | null, fn: () => Promise<T[]>, ttl = CACHE_TTL_S): Promise<T[]> {
    try {
      if (key) { const hit = await this.cache.getJson<T[]>(key); if (hit) return hit; }
      const value = await fn();
      if (key) await this.cache.setJson(key, value, ttl);
      return value;
    } catch (e) {
      this.logger.warn(`recommendation lookup failed: ${(e as Error).message}`);
      return [];
    }
  }

  /** Stored scores for the given sources → best score per target. co_purchase / co_view honour the configured minimum score. */
  private async scoresFor(sources: string[], algorithm: Algo, perSource: number, exclude: Set<string>, min = 0): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (const source of sources) {
      const rows = await this.prisma.productRecommendationScore.findMany({ where: { sourceProductId: source, algorithm, score: { gte: min } }, orderBy: { score: "desc" }, take: perSource + exclude.size, select: { targetProductId: true, score: true } });
      let taken = 0;
      for (const r of rows) {
        if (exclude.has(r.targetProductId)) continue;
        out.set(r.targetProductId, (out.get(r.targetProductId) ?? 0) + r.score);
        if (++taken >= perSource) break;
      }
    }
    return out;
  }
  private minScore = async (algo: Algo) => (algo === ALGO.CO_PURCHASE || algo === ALGO.CO_VIEW ? (await this.settings())["recommendations.min_score_threshold"] : 0);

  /** Loads cards for ranked ids, dropping inactive and out-of-stock products, keeping the ranking, capped at `limit`. */
  private async cards(ranked: Scored[], limit: number): Promise<RecoCard[]> {
    if (!ranked.length) return [];
    const products = await this.prisma.product.findMany({
      where: { id: { in: ranked.map((r) => r.id) }, isActive: true },
      select: {
        id: true, name: true, slug: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true, altText: true } },
        variants: { where: { isActive: true }, orderBy: { price: "asc" }, select: { id: true, price: true, comparePrice: true, inventory: { select: { quantity: true, reservedQuantity: true } } } },
      },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    const out: RecoCard[] = [];
    for (const r of ranked) {
      const p = byId.get(r.id);
      if (!p) continue;
      const inStock = p.variants.filter((v) => v.inventory.reduce((s, i) => s + Math.max(0, i.quantity - i.reservedQuantity), 0) > 0);
      const v = inStock[0]; // cheapest variant that is actually in stock; none in stock → product is skipped
      if (!v) continue;
      out.push({ id: p.id, name: p.name, slug: p.slug, price: v.price.toString(), comparePrice: v.comparePrice?.toString() ?? null, image: p.images[0] ?? null, averageRating: null, reviewCount: 0, algorithm: r.algorithm, variantId: v.id });
      if (out.length >= limit) break;
    }
    return out;
  }

  private ranked(map: Map<string, number>, algorithm: Algo): Scored[] {
    return [...map].sort((a, b) => b[1] - a[1]).map(([id, score]) => ({ id, score, algorithm }));
  }

  private async resolveId(idOrSlug: string): Promise<string | null> {
    if (!ID_RE.test(idOrSlug)) return null;
    const p = await this.prisma.product.findFirst({ where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] }, select: { id: true } });
    return p?.id ?? null;
  }

  // ── public queries ──────────────────────────────────────────────────────

  trending(): Promise<RecoCard[]> {
    return this.cached("reco:trending", async () => this.cards(this.ranked(await this.scoresFor([GLOBAL_SOURCE], ALGO.TRENDING, 20, new Set()), ALGO.TRENDING), RESULT_LIMIT));
  }

  async forYou(customerId?: string): Promise<RecoCard[]> {
    if (!customerId) return this.trending();
    return this.cached(`reco:foryou:${customerId}`, async () => {
      const personal = await this.personalIds(customerId);
      const purchased = await this.purchasedIds(customerId);
      let list = await this.cards(personal, RESULT_LIMIT);
      if (list.length < 5) { // fallback: pad with what's trending (never something they already bought)
        const have = new Set(list.map((c) => c.id));
        const extra = (await this.trending()).filter((c) => !have.has(c.id) && !purchased.has(c.id));
        list = [...list, ...extra].slice(0, RESULT_LIMIT);
      }
      return list;
    });
  }

  private async purchasedIds(customerId: string): Promise<Set<string>> {
    const rows = await this.prisma.orderItem.findMany({ where: { order: { customerId, status: { in: [...CONFIRMED_STATUSES] } } }, orderBy: { order: { createdAt: "desc" } }, take: 200, select: { productId: true } });
    return new Set(rows.map((r) => r.productId));
  }

  /** PERSONAL: not stored in the DB; ids are cached in Redis for 30 minutes. */
  private async personalIds(customerId: string): Promise<Scored[]> {
    const key = `reco:personal:${customerId}`;
    try { const hit = await this.cache.getJson<Scored[]>(key); if (hit) return hit; } catch { /* compute below */ }
    const purchasedRows = await this.prisma.orderItem.findMany({ where: { order: { customerId, status: { in: [...CONFIRMED_STATUSES] } } }, orderBy: { order: { createdAt: "desc" } }, take: 100, select: { productId: true } });
    const purchased = [...new Set(purchasedRows.map((r) => r.productId))].slice(0, 20);
    const viewedRows = await this.prisma.visitorEvent.findMany({ where: { customerId, eventType: "PRODUCT_VIEW", productId: { not: null } }, orderBy: { createdAt: "desc" }, take: 50, select: { productId: true } });
    const viewed = [...new Set(viewedRows.map((r) => r.productId).filter((x): x is string => !!x))].slice(0, 10);
    const owned = new Set(await this.purchasedIds(customerId));
    const total = new Map<string, number>();
    const merge = (m: Map<string, number>) => m.forEach((s, id) => total.set(id, (total.get(id) ?? 0) + s));
    merge(await this.scoresFor(purchased, ALGO.CO_PURCHASE, 3, owned, await this.minScore(ALGO.CO_PURCHASE)));
    merge(await this.scoresFor(viewed, ALGO.CO_VIEW, 2, owned, await this.minScore(ALGO.CO_VIEW)));
    const out = this.ranked(total, ALGO.PERSONAL).slice(0, RESULT_LIMIT * 2);
    try { await this.cache.setJson(key, out, PERSONAL_TTL_S); } catch { /* cache is best effort */ }
    return out;
  }

  async similar(idOrSlug: string): Promise<RecoCard[]> {
    const id = await this.resolveId(idOrSlug).catch(() => null);
    if (!id) return [];
    return this.cached(`reco:similar:${id}`, async () => {
      const seen = new Set([id]);
      const view = this.ranked(await this.scoresFor([id], ALGO.CO_VIEW, 5, seen, await this.minScore(ALGO.CO_VIEW)), ALGO.CO_VIEW);
      view.forEach((r) => seen.add(r.id));
      const cat = this.ranked(await this.scoresFor([id], ALGO.SAME_CATEGORY, 5, seen), ALGO.SAME_CATEGORY);
      return this.cards([...view, ...cat], 8);
    });
  }

  async boughtTogether(idOrSlug: string): Promise<RecoCard[]> {
    const id = await this.resolveId(idOrSlug).catch(() => null);
    if (!id) return [];
    return this.cached(`reco:boughttogether:${id}`, async () =>
      this.cards(this.ranked(await this.scoresFor([id], ALGO.CO_PURCHASE, 5, new Set([id]), await this.minScore(ALGO.CO_PURCHASE)), ALGO.CO_PURCHASE), 5));
  }

  /** Cart: co-purchase scores blended across all cart items, excluding what's already in the cart. Not cached (the cart changes constantly). */
  async forCart(productIds: string[]): Promise<RecoCard[]> {
    const ids = [...new Set(productIds.filter((p) => ID_RE.test(p)))].slice(0, 20);
    if (!ids.length) return [];
    return this.cached(null, async () =>
      this.cards(this.ranked(await this.scoresFor(ids, ALGO.CO_PURCHASE, 10, new Set(ids), await this.minScore(ALGO.CO_PURCHASE)), ALGO.CO_PURCHASE), 5));
  }

  // ── click tracking ──────────────────────────────────────────────────────

  /** Fire-and-forget: sanitises, writes, swallows every error. */
  recordClick(raw: unknown, who: { customerId?: string; anonymousId?: string }): void {
    void (async () => {
      try {
        const b = (raw ?? {}) as Record<string, unknown>;
        const productId = typeof b.productId === "string" && ID_RE.test(b.productId) ? b.productId : null;
        const algorithm = typeof b.algorithm === "string" ? b.algorithm.slice(0, 30) : null;
        const sourceContext = typeof b.sourceContext === "string" && (CONTEXTS as readonly string[]).includes(b.sourceContext) ? b.sourceContext : null;
        if (!productId || !algorithm || !sourceContext) return;
        await this.prisma.recommendationClick.create({ data: { productId, algorithm, sourceContext, customerId: who.customerId ?? null, anonymousId: who.anonymousId ?? null } });
      } catch (e) { this.logger.warn(`click not recorded: ${(e as Error).message}`); }
    })();
  }

  /** After an order is confirmed: clicks (last 7 days) on products in that order, by the same customer/browser, count as converted. */
  markConvertedInBackground(orderId: string): void {
    void (async () => {
      try {
        const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { customerId: true, metadata: true, items: { select: { productId: true } } } });
        if (!order) return;
        const anon = (order.metadata as { anonymousId?: string } | null)?.anonymousId;
        const who = [...(order.customerId ? [{ customerId: order.customerId }] : []), ...(anon ? [{ anonymousId: anon }] : [])];
        if (!who.length) return;
        await this.prisma.recommendationClick.updateMany({ where: { converted: false, productId: { in: order.items.map((i) => i.productId) }, createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) }, OR: who }, data: { converted: true } });
      } catch (e) { this.logger.warn(`conversion marking failed: ${(e as Error).message}`); }
    })();
  }
}
