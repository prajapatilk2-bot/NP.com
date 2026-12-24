import type { Banner, CmsPage, NavMenu } from "@/types/api";
import type { LinkTarget } from "@nutropact/blocks";
import { apiFetch, qs, type Paginated } from "./client";

export interface PageInput {
  slug: string;
  title: string;
  status?: string;
  publishAt?: string;
  isPublished?: boolean;
  isHomepage?: boolean;
  metaTitle?: string;
  metaDescription?: string;
  seoTitle?: string;
  seoDescription?: string;
  ogImageMediaId?: string | null;
  noindex?: boolean;
  showHeader?: boolean;
  showFooter?: boolean;
  layout?: string;
  blocks?: Record<string, unknown>[];
  sections?: Record<string, unknown>[];
}
export interface BannerInput { name: string; imageUrl: string; mobileImageUrl?: string; imageMediaId?: string | null; mobileImageMediaId?: string | null; tabletImageUrl?: string; tabletImageMediaId?: string | null; linkUrl?: string | LinkTarget; altText?: string; isActive?: boolean; sortOrder?: number; startsAt?: string; endsAt?: string; targetSegmentId?: string | null }

export const listPages = (q: { page?: number; limit?: number; search?: string; status?: string } = {}) => apiFetch<Paginated<CmsPage>>(`/admin/cms/pages${qs({ ...q })}`);
export const getPage = (id: string) => apiFetch<CmsPage>(`/admin/cms/pages/${id}`);
export const createPage = (i: PageInput) => apiFetch<CmsPage>("/admin/cms/pages", { method: "POST", body: i });
export const updatePage = (id: string, i: Partial<PageInput>) => apiFetch<CmsPage>(`/admin/cms/pages/${id}`, { method: "PATCH", body: i });
export const deletePage = (id: string) => apiFetch<unknown>(`/admin/cms/pages/${id}`, { method: "DELETE" });
export const setPageHomepage = (id: string) => apiFetch<CmsPage>(`/admin/cms/pages/${id}/homepage`, { method: "PATCH" });
export const getPageWhereUsed = (id: string) => apiFetch<{ menus: { type: string; id: string; name: string; location?: string }[]; banners: { type: string; id: string; name: string }[]; blocks: { type: string; id: string; field: string }[] }>(`/admin/cms/pages/${id}/where-used`);
export const getWhereUsed = (targetType: string, targetId: string) => apiFetch<{ menus: { type: string; id: string; name: string; location?: string }[]; banners: { type: string; id: string; name: string }[]; blocks: { type: string; id: string; field: string }[] }>(`/admin/cms/where-used/${targetType}/${targetId}`);
export const publishPage = (id: string) => apiFetch<CmsPage>(`/admin/cms/pages/${id}/publish`, { method: "POST" });
export const unpublishPage = (id: string) => apiFetch<CmsPage>(`/admin/cms/pages/${id}/unpublish`, { method: "POST" });
export const duplicatePage = (id: string) => apiFetch<CmsPage>(`/admin/cms/pages/${id}/duplicate`, { method: "POST" });
export const listRevisions = (id: string) => apiFetch<{ id: string; pageId: string; blocks: unknown[]; createdBy: string | null; createdAt: string }[]>(`/admin/cms/pages/${id}/revisions`);
export const restoreRevision = (id: string, revisionId: string) => apiFetch<CmsPage>(`/admin/cms/pages/${id}/revisions/${revisionId}/restore`, { method: "POST" });
export const getPagePreviewToken = (id: string) => apiFetch<{ token: string; ttlSeconds: number }>(`/admin/cms/pages/${id}/preview-token`, { method: "POST" });
export const listBanners = (q: { page?: number; limit?: number; search?: string } = {}) => apiFetch<Paginated<Banner>>(`/admin/cms/banners${qs({ ...q })}`);
export const createBanner = (i: BannerInput) => apiFetch<Banner>("/admin/cms/banners", { method: "POST", body: i });
export const updateBanner = (id: string, i: Partial<BannerInput>) => apiFetch<Banner>(`/admin/cms/banners/${id}`, { method: "PATCH", body: i });
export const deleteBanner = (id: string) => apiFetch<unknown>(`/admin/cms/banners/${id}`, { method: "DELETE" });
export const listMenus = () => apiFetch<NavMenu[]>("/admin/cms/menus");
export const updateMenu = (location: string, items: Record<string, unknown>[], config?: Record<string, unknown>) => apiFetch<NavMenu>(`/admin/cms/menus/${location}`, { method: "PATCH", body: config ? { items, config } : { items } });
export const listTemplates = () => apiFetch<{ id: string; name: string; blocks: unknown[]; createdAt: string }[]>(`/admin/cms/templates`);
export const getTemplate = (id: string) => apiFetch<{ id: string; name: string; blocks: unknown[]; createdAt: string }>(`/admin/cms/templates/${id}`);
export const createTemplate = (body: { name: string; blocks?: unknown[] }) => apiFetch<{ id: string; name: string; blocks: unknown[] }>(`/admin/cms/templates`, { method: "POST", body });
export const updateTemplate = (id: string, body: { name?: string; blocks?: unknown[] }) => apiFetch<{ id: string; name: string; blocks: unknown[] }>(`/admin/cms/templates/${id}`, { method: "PATCH", body });
export const deleteTemplate = (id: string) => apiFetch<unknown>(`/admin/cms/templates/${id}`, { method: "DELETE" });
export const listContactMessages = (q: { page?: number; limit?: number; search?: string; isRead?: string } = {}) => apiFetch<Paginated<{ id: string; name: string; email: string; message: string; isRead: boolean; createdAt: string }>>(`/admin/cms/contact-messages${qs({ ...q })}`);
export const deleteContactMessage = (id: string) => apiFetch<unknown>(`/admin/cms/contact-messages/${id}`, { method: "DELETE" });
