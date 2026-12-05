export const SEO_SETTING_DEFAULTS = {
  "seo.site_name": "NutroPact",
  "seo.site_tagline": "Premium Sports Nutrition",
  "seo.default_meta_description": "Shop premium sports nutrition supplements at NutroPact. Protein powders, pre-workouts, vitamins and more.",
  "seo.og_default_image": "",
  "seo.twitter_handle": "",
  "seo.google_verification": "",
  "seo.bing_verification": "",
  "general.storefront_url": "https://www.nutropact.com",
  "general.company_name": "NutroPact",
  "general.company_email": "hello@nutropact.com",
  "general.company_phone": "",
  "general.company_address": "",
} as const;

export type SeoSettingKey = keyof typeof SEO_SETTING_DEFAULTS;
export const SEO_SETTING_KEYS = Object.keys(SEO_SETTING_DEFAULTS) as SeoSettingKey[];
export const STATIC_PAGES = ["/", "/products", "/about", "/contact"];
