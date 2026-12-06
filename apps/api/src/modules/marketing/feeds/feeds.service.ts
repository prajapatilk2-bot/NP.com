import { Injectable } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import { CacheService } from "../../../common/cache/cache.service";

const TTL = 3600;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const plain = (s?: string | null, n = 500) => (s ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

interface FeedVariant { id: string; name: string; price: number; inStock: boolean }
interface FeedProduct { id: string; slug: string; name: string; description: string; images: string[]; variants: FeedVariant[] }

@Injectable()
export class FeedsService {
  constructor(private readonly prisma: PrismaClient, private readonly cache: CacheService) {}

  async storefrontUrl(): Promise<string> {
    const row = await this.prisma.settings.findUnique({ where: { key: "general.storefront_url" } });
    return (row?.value || "https://www.nutropact.com").replace(/\/$/, "");
  }

  /** Active products with their active variants and computed availability. Prices come from the database only. */
  private async load(): Promise<FeedProduct[]> {
    const products = await this.prisma.product.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "asc" },
      include: {
        images: { orderBy: { sortOrder: "asc" }, select: { url: true } },
        variants: { where: { isActive: true }, include: { inventory: { select: { quantity: true, reservedQuantity: true } } } },
      },
    });
    return products.map((p) => ({
      id: p.id, slug: p.slug, name: p.name, description: plain(p.description ?? p.shortDescription), images: p.images.map((i) => i.url),
      variants: p.variants.map((v) => ({
        id: v.id, name: v.name, price: Number(v.price),
        inStock: v.inventory.reduce((s, i) => s + Math.max(0, i.quantity - i.reservedQuantity), 0) > 0,
      })),
    }));
  }

  async pinterest() {
    const hit = await this.cache.getJson<unknown>("feed:pinterest");
    if (hit) return hit;
    const base = await this.storefrontUrl();
    const items = (await this.load()).filter((p) => p.variants.some((v) => v.inStock)).map((p) => {
      const live = p.variants.filter((v) => v.inStock);
      const min = Math.min(...live.map((v) => v.price));
      return {
        id: p.id, title: p.name, description: p.description, link: `${base}/products/${p.slug}`, image_link: p.images[0] ?? "",
        additional_image_link: p.images.slice(1, 5), price: `${min.toFixed(2)} INR`, availability: "in stock", condition: "new",
        google_product_category: "5765", brand: "NutroPact", item_group_id: p.id,
      };
    });
    const out = { items };
    await this.cache.setJson("feed:pinterest", out, TTL);
    return out;
  }

  /** One entry per active in-stock variant. */
  async googleShoppingItems() {
    const hit = await this.cache.getJson<Record<string, unknown>[]>("feed:google-shopping");
    if (hit) return hit;
    const base = await this.storefrontUrl();
    const items = (await this.load()).flatMap((p) => p.variants.filter((v) => v.inStock).map((v) => ({
      id: `${p.id}_${v.id}`, item_group_id: p.id, title: v.name && v.name !== p.name ? `${p.name} - ${v.name}` : p.name, description: p.description,
      link: `${base}/products/${p.slug}`, image_link: p.images[0] ?? "", availability: "in stock", price: `${v.price.toFixed(2)} INR`, brand: "NutroPact",
      condition: "new", google_product_category: "5765", identifier_exists: "no", shipping: { country: "IN", price: "0 INR" },
    })));
    await this.cache.setJson("feed:google-shopping", items, TTL);
    return items;
  }

  async googleShoppingXml(): Promise<string> {
    const [base, items] = await Promise.all([this.storefrontUrl(), this.googleShoppingItems()]);
    const body = (items as Record<string, any>[]).map((i) => `    <item>
      <g:id>${esc(i.id)}</g:id>
      <g:item_group_id>${esc(i.item_group_id)}</g:item_group_id>
      <title>${esc(i.title)}</title>
      <description>${esc(i.description || i.title)}</description>
      <link>${esc(i.link)}</link>
${i.image_link ? `      <g:image_link>${esc(i.image_link)}</g:image_link>\n` : ""}
      <g:availability>${i.availability}</g:availability>
      <g:price>${esc(i.price)}</g:price>
      <g:brand>${i.brand}</g:brand>
      <g:condition>${i.condition}</g:condition>
      <g:google_product_category>${i.google_product_category}</g:google_product_category>
      <g:identifier_exists>${i.identifier_exists}</g:identifier_exists>
      <g:shipping><g:country>${i.shipping.country}</g:country><g:price>${i.shipping.price}</g:price></g:shipping>
    </item>`).join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>NutroPact</title>
    <link>${esc(base)}</link>
    <description>NutroPact product feed</description>
${body}
  </channel>
</rss>
`;
  }
}
