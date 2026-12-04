import { getProducts, type ProductQuery } from "@/lib/api/products";
import type { Paginated, Product } from "@/types/api";
import { toNumber } from "./format";
import { PRODUCTS_PAGE_SIZE } from "./site";

export type SortKey = "newest" | "price_asc" | "price_desc" | "featured" | "name_asc";
export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: Low to High" },
  { value: "price_desc", label: "Price: High to Low" },
  { value: "featured", label: "Featured" },
  { value: "name_asc", label: "Name: A–Z" },
];

export interface CatalogParams { page: number; sort: SortKey; categoryId?: string; minPrice?: number; maxPrice?: number }

const num = (v: string | string[] | undefined) => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

export function parseCatalogParams(sp: Record<string, string | string[] | undefined>): CatalogParams {
  const sort = (Array.isArray(sp.sort) ? sp.sort[0] : sp.sort) as SortKey | undefined;
  return {
    page: Math.floor(num(sp.page) ?? 1),
    sort: SORT_OPTIONS.some((o) => o.value === sort) ? (sort as SortKey) : "newest",
    minPrice: num(sp.minPrice),
    maxPrice: num(sp.maxPrice),
  };
}

/**
 * The API sorts only by newest/oldest/name. Price and "featured" ordering are applied here over up to 100 rows.
 * TODO(api): add price_asc / price_desc / featured sorts server-side so large catalogues paginate correctly.
 */
export async function loadCatalog(p: CatalogParams): Promise<{ result: Paginated<Product> | null; error: string | null }> {
  const base: ProductQuery = { categoryId: p.categoryId, minPrice: p.minPrice, maxPrice: p.maxPrice };
  if (p.sort === "newest" || p.sort === "name_asc") {
    const r = await getProducts({ ...base, page: p.page, limit: PRODUCTS_PAGE_SIZE, sort: p.sort });
    return { result: r.data, error: r.error?.message ?? null };
  }
  const r = await getProducts({ ...base, page: 1, limit: 100, sort: "newest" });
  if (!r.data) return { result: null, error: r.error.message };
  const price = (x: Product) => x.minPrice ?? toNumber(x.variants[0]?.price);
  const sorted = [...r.data.data].sort((a, b) =>
    p.sort === "price_asc" ? price(a) - price(b) : p.sort === "price_desc" ? price(b) - price(a) : Number(b.isFeatured) - Number(a.isFeatured));
  const start = (p.page - 1) * PRODUCTS_PAGE_SIZE;
  return { result: { ...r.data, data: sorted.slice(start, start + PRODUCTS_PAGE_SIZE), page: p.page, limit: PRODUCTS_PAGE_SIZE, totalPages: Math.max(1, Math.ceil(sorted.length / PRODUCTS_PAGE_SIZE)) }, error: null };
}
