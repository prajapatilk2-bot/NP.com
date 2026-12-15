import type { Category } from "@/types/api";
import { apiFetch } from "./client";

export interface CategoryInput { name: string; slug?: string; description?: string; parentId?: string | null; imageUrl?: string; imageMediaId?: string | null; metaTitle?: string; metaDescription?: string; sortOrder?: number; isActive?: boolean }
export const listCategories = () => apiFetch<Category[]>("/admin/categories");
export const createCategory = (i: CategoryInput) => apiFetch<Category>("/admin/categories", { method: "POST", body: i });
export const updateCategory = (id: string, i: Partial<CategoryInput>) => apiFetch<Category>(`/admin/categories/${id}`, { method: "PATCH", body: i });
export const deleteCategory = (id: string) => apiFetch<unknown>(`/admin/categories/${id}`, { method: "DELETE" });
export const reorderCategories = (items: { id: string; sortOrder: number }[]) => apiFetch<unknown>("/admin/categories/reorder", { method: "PATCH", body: items });
