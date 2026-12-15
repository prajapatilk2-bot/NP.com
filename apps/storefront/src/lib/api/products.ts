import type { Paginated, Product } from "@/types/api";
import { apiFetch, qs } from "./client";

export interface ProductQuery {
  page?: number;
  limit?: number;
  categoryId?: string;
  minPrice?: number;
  maxPrice?: number;
  isFeatured?: boolean;
  search?: string;
  sort?: "newest" | "oldest" | "name_asc" | "name_desc" | "price_asc" | "price_desc" | "featured";
}

export const getProducts = (params: ProductQuery = {}) => apiFetch<Paginated<Product>>(`/products${qs({ ...params })}`, { revalidate: 60 });
export const getProduct = (slug: string) => apiFetch<Product>(`/products/${encodeURIComponent(slug)}`, { revalidate: 60 });
export const getRelated = (slug: string) => apiFetch<Product[]>(`/products/${encodeURIComponent(slug)}/related`, { revalidate: 60 });
export const search = (q: string, page = 1, signal?: AbortSignal) =>
  apiFetch<Paginated<Product>>(`/products/search${qs({ q, page, limit: 24 })}`, { cache: "no-store", signal });
export const getProductsByIds = (ids: string[]) => apiFetch<Product[]>(`/products/by-ids?ids=${ids.map(encodeURIComponent).join(",")}`, { revalidate: 60 });
