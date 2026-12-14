import type { Product, ProductImage, ProductVariant } from "@/types/api";
import { apiFetch, qs, type Paginated } from "./client";

export interface AdminProductQuery { page?: number; limit?: number; search?: string; categoryId?: string; isActive?: boolean; isFeatured?: boolean; sort?: string }
export interface VariantInput { name: string; sku: string; price: number; comparePrice?: number; costPrice?: number; weight?: number; weightUnit?: string; isActive?: boolean; lowStockThreshold?: number }
export interface ProductInput { name: string; slug?: string; description?: string; shortDescription?: string; isActive?: boolean; isFeatured?: boolean; metaTitle?: string; metaDescription?: string; tags?: string[]; categoryIds?: string[]; variants?: VariantInput[] }

export const listProducts = (q: AdminProductQuery = {}) => apiFetch<Paginated<Product>>(`/admin/products${qs({ ...q })}`);
export const getProduct = (id: string) => apiFetch<Product>(`/admin/products/${id}`);
export const createProduct = (input: ProductInput) => apiFetch<Product>("/admin/products", { method: "POST", body: input });
export const updateProduct = (id: string, input: Partial<Omit<ProductInput, "variants">>) => apiFetch<Product>(`/admin/products/${id}`, { method: "PATCH", body: input });
export const deleteProduct = (id: string) => apiFetch<unknown>(`/admin/products/${id}`, { method: "DELETE" });
export const addImage = (id: string, img: { url: string; altText?: string; sortOrder?: number; mediaId?: string | null }) => apiFetch<ProductImage>(`/admin/products/${id}/images`, { method: "POST", body: img });
export const reorderImages = (id: string, items: { id: string; sortOrder: number }[]) => apiFetch<ProductImage[]>(`/admin/products/${id}/images/reorder`, { method: "PATCH", body: items });
export const deleteImage = (id: string, imageId: string) => apiFetch<unknown>(`/admin/products/${id}/images/${imageId}`, { method: "DELETE" });
export const createVariant = (id: string, v: VariantInput) => apiFetch<ProductVariant>(`/admin/products/${id}/variants`, { method: "POST", body: v });
export const updateVariant = (id: string, vid: string, v: Partial<VariantInput>) => apiFetch<ProductVariant>(`/admin/products/${id}/variants/${vid}`, { method: "PATCH", body: v });
export const deleteVariant = (id: string, vid: string) => apiFetch<unknown>(`/admin/products/${id}/variants/${vid}`, { method: "DELETE" });
