import type { Banner, CmsPage, NavMenu } from "@/types/api";
import { apiFetch, qs, type Paginated } from "./client";

export interface PageInput { slug: string; title: string; metaTitle?: string; metaDescription?: string; isPublished?: boolean; sections?: Record<string, unknown>[] }
export interface BannerInput { name: string; imageUrl: string; mobileImageUrl?: string; imageMediaId?: string | null; mobileImageMediaId?: string | null; tabletImageUrl?: string; tabletImageMediaId?: string | null; linkUrl?: string; altText?: string; isActive?: boolean; sortOrder?: number; startsAt?: string; endsAt?: string; targetSegmentId?: string | null }

export const listPages = (q: { page?: number; limit?: number; search?: string } = {}) => apiFetch<Paginated<CmsPage>>(`/admin/cms/pages${qs({ ...q })}`);
export const createPage = (i: PageInput) => apiFetch<CmsPage>("/admin/cms/pages", { method: "POST", body: i });
export const updatePage = (id: string, i: Partial<PageInput>) => apiFetch<CmsPage>(`/admin/cms/pages/${id}`, { method: "PATCH", body: i });
export const deletePage = (id: string) => apiFetch<unknown>(`/admin/cms/pages/${id}`, { method: "DELETE" });
export const listBanners = (q: { page?: number; limit?: number; search?: string } = {}) => apiFetch<Paginated<Banner>>(`/admin/cms/banners${qs({ ...q })}`);
export const createBanner = (i: BannerInput) => apiFetch<Banner>("/admin/cms/banners", { method: "POST", body: i });
export const updateBanner = (id: string, i: Partial<BannerInput>) => apiFetch<Banner>(`/admin/cms/banners/${id}`, { method: "PATCH", body: i });
export const deleteBanner = (id: string) => apiFetch<unknown>(`/admin/cms/banners/${id}`, { method: "DELETE" });
export const listMenus = () => apiFetch<NavMenu[]>("/admin/cms/menus");
export const updateMenu = (location: string, items: Record<string, unknown>[], config?: Record<string, unknown>) => apiFetch<NavMenu>(`/admin/cms/menus/${location}`, { method: "PATCH", body: config ? { items, config } : { items } });
