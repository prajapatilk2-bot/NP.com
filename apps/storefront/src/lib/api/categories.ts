import type { Category, CategoryDetail } from "@/types/api";
import { apiFetch, qs } from "./client";

export const getCategories = () => apiFetch<Category[]>("/categories", { revalidate: 60 });
export const getCategory = (slug: string, page = 1) => apiFetch<CategoryDetail>(`/categories/${encodeURIComponent(slug)}${qs({ page, limit: 1 })}`, { revalidate: 60 });
