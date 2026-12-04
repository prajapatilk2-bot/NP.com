import type { Banner, CmsPage, HomepageData, NavMenu } from "@/types/api";
import { apiFetch } from "./client";

export const getHomepage = () => apiFetch<HomepageData>("/cms/homepage", { revalidate: 60 });
export const getPage = (slug: string) => apiFetch<CmsPage>(`/cms/pages/${encodeURIComponent(slug)}`, { revalidate: 60 });
export const getBanners = () => apiFetch<Banner[]>("/cms/banners", { revalidate: 60 });
export const getMenu = (location: "header" | "footer" | "mobile") => apiFetch<NavMenu>(`/cms/menus/${location}`, { revalidate: 60 });
