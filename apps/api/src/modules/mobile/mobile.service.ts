import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import { readFileSync } from "fs";
import { join } from "path";
import { CacheService } from "../../common/cache/cache.service";
import { CategoriesService } from "../categories/categories.service";
import { CmsService } from "../cms/cms.service";
import { ProductsService } from "../products/products.service";
import { RecommendationsService } from "../recommendations/recommendations.service";
import type { DeviceTokenDto } from "./dto/mobile.dto";

const TTL_S = 60;
export const KEY_DEVICE_TOKENS = "mobile.device_tokens";
export const MAX_TOKENS_PER_CUSTOMER = 1000;
interface StoredToken { customerId: string; token: string; platform: string; deviceId: string; registeredAt: string }

const appVersion = (() => { try { return (JSON.parse(readFileSync(join(__dirname, "../../../package.json"), "utf8")) as { version?: string }).version || "1.0.0"; } catch { return "1.0.0"; } })();

@Injectable()
export class MobileService {
  private readonly logger = new Logger(MobileService.name);
  constructor(
    private readonly prisma: PrismaClient, private readonly cache: CacheService, private readonly cms: CmsService,
    private readonly categories: CategoriesService, private readonly products: ProductsService, private readonly reco: RecommendationsService,
  ) {}

  /** Cache-aside with a 60s TTL. A cache failure never fails the request. */
  private async cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
    try { const hit = await this.cache.getJson<T>(key); if (hit) return hit; } catch { /* fall through */ }
    const value = await fn();
    try { await this.cache.setJson(key, value, TTL_S); } catch { /* ignore */ }
    return value;
  }

  /** A section that fails degrades to its fallback instead of failing the whole response. */
  private async safe<T>(label: string, fallback: T, fn: () => Promise<T>): Promise<T> {
    try { return await fn(); } catch (e) { this.logger.warn(`mobile ${label} failed: ${(e as Error).message}`); return fallback; }
  }

  private async settingsMap(keys: string[]) {
    const rows = await this.prisma.settings.findMany({ where: { key: { in: keys } } });
    return new Map(rows.map((r) => [r.key, r.value]));
  }

  config() {
    return this.cached("mobile:config", async () => {
      const s = await this.settingsMap(["mobile.min_app_version", "mobile.maintenance_mode", "seo.site_name", "store.name", "store.currency", "general.company_email", "store.support_email", "payment.razorpay_key_id"]);
      const reco = await this.safe("reco settings", null, () => this.reco.settings());
      return {
        version: appVersion,
        minAppVersion: s.get("mobile.min_app_version") || "1.0.0",
        maintenanceMode: s.get("mobile.maintenance_mode") === "true",
        features: { recommendations: reco ? Object.entries(reco).some(([k, v]) => k.startsWith("recommendations.show") && v === true) : true, automation: true, whatsappOptIn: true },
        storeName: s.get("seo.site_name") || s.get("store.name") || "NutroPact",
        currency: s.get("store.currency") || "INR",
        supportEmail: s.get("general.company_email") || s.get("store.support_email") || "",
        // The PUBLIC Razorpay key id only. The secret and webhook secret are never read here.
        razorpayKeyId: s.get("payment.razorpay_key_id") || "",
      };
    });
  }

  home(customerId?: string) {
    return this.cached(`mobile:home:${customerId ?? "anon"}`, async () => {
      const [banners, featuredCategories, trending, forYou, flashSale] = await Promise.all([
        this.safe("banners", [] as unknown[], () => this.cms.publicBanners(customerId)),
        this.safe("categories", [] as unknown[], async () => {
          const tree = await this.categories.tree();
          return tree.map(({ children: _c, _count, ...c }) => ({ ...c, productCount: _count.productMaps })).sort((a, b) => b.productCount - a.productCount).slice(0, 6);
        }),
        this.safe("trending", [] as unknown[], async () => (await this.reco.trending()).slice(0, 8)),
        this.safe("forYou", [] as unknown[], async () => (await this.reco.forYou(customerId)).slice(0, 8)),
        this.safe("flashSale", { coupon: null, endsAt: null } as { coupon: unknown; endsAt: Date | null }, () => this.flashSale()),
      ]);
      return { banners, featuredCategories, trending, forYou, flashSale };
    });
  }

  /** The active, time-limited coupon that ends soonest (public fields only — no usage counters). */
  private async flashSale() {
    const now = new Date();
    const c = await this.prisma.coupon.findFirst({
      where: { isActive: true, endsAt: { gt: now }, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }] },
      orderBy: { endsAt: "asc" },
      select: { id: true, code: true, name: true, type: true, value: true, minimumOrderAmount: true, maximumDiscountAmount: true, startsAt: true, endsAt: true, usageLimit: true, usedCount: true },
    });
    if (!c || (c.usageLimit !== null && c.usedCount >= c.usageLimit)) return { coupon: null, endsAt: null };
    const { usageLimit: _l, usedCount: _u, ...pub } = c;
    return { coupon: pub, endsAt: c.endsAt };
  }

  async product(slug: string, customerId?: string) {
    const base = await this.cached(`mobile:product:${slug}`, async () => {
      const product = await this.products.findBySlug(slug); // 404 for unknown / inactive
      const [boughtTogether, similar] = await Promise.all([
        this.safe("boughtTogether", [] as unknown[], async () => (await this.reco.boughtTogether(product.id)).slice(0, 4)),
        this.safe("similar", [] as unknown[], async () => (await this.reco.similar(product.id)).slice(0, 4)),
      ]);
      return { product, boughtTogether, similar };
    });
    // Per-customer, so never cached.
    const inWishlist = customerId ? !!(await this.prisma.wishlistItem.findUnique({ where: { customerId_productId: { customerId, productId: base.product.id } }, select: { productId: true } }).catch(() => null)) : false;
    return { ...base, inWishlist };
  }

  /** Stores a push token in Settings (mobile.device_tokens): deduplicated by deviceId, newest kept, max 1000 per customer. */
  async registerDeviceToken(customerId: string, dto: DeviceTokenDto) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const row = await tx.settings.findUnique({ where: { key: KEY_DEVICE_TOKENS } });
          let all: StoredToken[] = [];
          try { const parsed = row ? JSON.parse(row.value) : []; if (Array.isArray(parsed)) all = parsed; } catch { /* corrupt → start fresh */ }
          all = all.filter((t) => t.deviceId !== dto.deviceId);
          all.push({ customerId, token: dto.token, platform: dto.platform, deviceId: dto.deviceId, registeredAt: new Date().toISOString() });
          const mine = all.filter((t) => t.customerId === customerId);
          if (mine.length > MAX_TOKENS_PER_CUSTOMER) {
            const drop = new Set(mine.slice(0, mine.length - MAX_TOKENS_PER_CUSTOMER)); // array order = registration order
            all = all.filter((t) => !drop.has(t));
          }
          const value = JSON.stringify(all);
          await tx.settings.upsert({ where: { key: KEY_DEVICE_TOKENS }, create: { key: KEY_DEVICE_TOKENS, value }, update: { value } });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        return { registered: true, deviceId: dto.deviceId, platform: dto.platform };
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2034" || e.code === "P2002") && attempt < 3) continue; // concurrent write → retry
        throw e;
      }
    }
    throw new NotFoundException("Could not register device token");
  }
}
