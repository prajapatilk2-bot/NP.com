export const SITE_NAME = "NutroPact";
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
export const SITE_DESCRIPTION =
  "India's premium sports nutrition brand. Authentic, lab-tested whey protein, pre-workout and daily vitamins, delivered across India.";

/**
 * Marketing copy only. The authoritative shipping rule lives server-side (Settings: shipping.free_above).
 * TODO: expose it from the API and read it here instead of this constant.
 */
export const FREE_SHIPPING_THRESHOLD = 999;

export const PRODUCTS_PAGE_SIZE = 12;
