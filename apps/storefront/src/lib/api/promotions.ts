import type { Bundle, FlashSale } from "@/types/api";
import { apiFetch } from "./client";

/** Active flash sales (category scopes already expanded to product ids). Cached 5 minutes. */
export const getActiveFlashSales = () => apiFetch<FlashSale[]>("/promotions/active-flash-sales", { revalidate: 300 });
export const getBundles = () => apiFetch<Bundle[]>("/promotions/bundles", { revalidate: 60 });
export const getBundle = (slug: string) => apiFetch<Bundle>(`/promotions/bundles/${encodeURIComponent(slug)}`, { revalidate: 60 });
