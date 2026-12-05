export const SITE_NAME = "NutroPact";
/** Canonical public origin. NEXT_PUBLIC_STOREFRONT_URL wins; the hardcoded fallback means the build never fails without it. */
export const SITE_URL = (process.env.NEXT_PUBLIC_STOREFRONT_URL || "https://www.nutropact.com").replace(/\/$/, "");
export const SITE_DESCRIPTION =
  "India's premium sports nutrition brand. Authentic, lab-tested whey protein, pre-workout and daily vitamins, delivered across India.";

/**
 * Marketing copy only. The authoritative shipping rule lives server-side (Settings: shipping.free_above).
 * TODO: expose it from the API and read it here instead of this constant.
 */
export const FREE_SHIPPING_THRESHOLD = 999;

export const PRODUCTS_PAGE_SIZE = 12;
