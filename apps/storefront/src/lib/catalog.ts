import { getProducts } from "@/lib/api/products";
import type { Paginated, Product } from "@/types/api";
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

export async function loadCatalog(p: CatalogParams): Promise<{ result: Paginated<Product> | null; error: string | null }> {
  const r = await getProducts({ categoryId: p.categoryId, minPrice: p.minPrice, maxPrice: p.maxPrice, page: p.page, limit: PRODUCTS_PAGE_SIZE, sort: p.sort });
  return { result: r.data, error: r.error?.message ?? null };
}
