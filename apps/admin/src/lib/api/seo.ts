import { apiFetch } from "./client";

export type SeoSettingsMap = Record<string, string>;
export interface FaqItem { question: string; answer: string }
export interface ProductSeoInput { metaTitle?: string; metaDescription?: string; metaKeywords?: string; ogImage?: string; canonicalUrl?: string; faqItems?: FaqItem[] }
export interface CategorySeoInput { metaTitle?: string; metaDescription?: string; ogImage?: string; faqItems?: FaqItem[] }

export const getSeoSettings = () => apiFetch<SeoSettingsMap>("/admin/seo/settings");
export const updateSeoSettings = (values: SeoSettingsMap) => apiFetch<SeoSettingsMap>("/admin/seo/settings", { method: "PATCH", body: values });
export const updateProductSeo = (id: string, body: ProductSeoInput) => apiFetch<unknown>(`/admin/products/${id}/seo`, { method: "PATCH", body });
export const updateCategorySeo = (id: string, body: CategorySeoInput) => apiFetch<unknown>(`/admin/categories/${id}/seo`, { method: "PATCH", body });
