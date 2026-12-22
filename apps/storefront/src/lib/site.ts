export const SITE_NAME = "NutroPact";
/** Canonical public origin. NEXT_PUBLIC_STOREFRONT_URL wins; the hardcoded fallback means the build never fails without it. */
export const SITE_URL = (process.env.NEXT_PUBLIC_STOREFRONT_URL || "https://www.nutropact.com").replace(/\/$/, "");
export const SITE_DESCRIPTION =
  "India's premium sports nutrition brand. Authentic, lab-tested whey protein, pre-workout and daily vitamins, delivered across India.";

export const PRODUCTS_PAGE_SIZE = 12;
