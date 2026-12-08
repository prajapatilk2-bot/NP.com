import { apiFetch } from "./client";

export interface PublicSettings {
  "store.name": string;
  "store.tagline": string;
  "store.description": string;
  "store.currency": string;
  "store.currency_symbol": string;
  "store.currency_position": string;
  "store.support_email": string;
  "store.support_phone": string;
  "store.logo_url": string;
  "store.whatsapp_number": string;
  "store.status": string;
  "store.maintenance_msg": string;
  "brand.favicon_url": string;
  "brand.logo_dark_url": string;
  "brand.og_image_url": string;
  "brand.primary_color": string;
  "brand.accent_color": string;
  "seo.title_template": string;
  "seo.description_template": string;
  "seo.og_locale": string;
  "seo.twitter_card": string;
  "seo.twitter_site": string;
  "social.facebook_url": string;
  "social.instagram_url": string;
  "social.twitter_url": string;
  "social.youtube_url": string;
  "social.pinterest_url": string;
  "social.linkedin_url": string;
  "social.whatsapp_number": string;
  "social.show_whatsapp_widget": string;
  "analytics.ga4_id": string;
  "analytics.gtm_id": string;
  "analytics.facebook_pixel_id": string;
  "analytics.hotjar_id": string;
  "analytics.clarity_id": string;
  "analytics.custom_head_scripts": string;
  "analytics.custom_body_end_scripts": string;
  "checkout.guest_checkout_enabled": string;
  "checkout.terms_required": string;
  "checkout.terms_page_url": string;
}

export const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  "store.name": "NutroPact",
  "store.tagline": "Premium Sports Nutrition",
  "store.description": "India's premium sports nutrition brand. Authentic, lab-tested whey protein, pre-workout and daily vitamins, delivered across India.",
  "store.currency": "INR",
  "store.currency_symbol": "₹",
  "store.currency_position": "BEFORE",
  "store.support_email": "",
  "store.support_phone": "",
  "store.logo_url": "",
  "store.whatsapp_number": "",
  "store.status": "OPEN",
  "store.maintenance_msg": "We'll be back shortly. Thank you for your patience.",
  "brand.favicon_url": "",
  "brand.logo_dark_url": "",
  "brand.og_image_url": "",
  "brand.primary_color": "#FF6B00",
  "brand.accent_color": "",
  "seo.title_template": "%s | NutroPact",
  "seo.description_template": "",
  "seo.og_locale": "en_IN",
  "seo.twitter_card": "summary_large_image",
  "seo.twitter_site": "",
  "social.facebook_url": "",
  "social.instagram_url": "",
  "social.twitter_url": "",
  "social.youtube_url": "",
  "social.pinterest_url": "",
  "social.linkedin_url": "",
  "social.whatsapp_number": "",
  "social.show_whatsapp_widget": "false",
  "analytics.ga4_id": "",
  "analytics.gtm_id": "",
  "analytics.facebook_pixel_id": "",
  "analytics.hotjar_id": "",
  "analytics.clarity_id": "",
  "analytics.custom_head_scripts": "",
  "analytics.custom_body_end_scripts": "",
  "checkout.guest_checkout_enabled": "true",
  "checkout.terms_required": "false",
  "checkout.terms_page_url": "",
};

export async function getPublicSettings(): Promise<PublicSettings> {
  try {
    const { data } = await apiFetch<Record<string, string>>("/public/settings", { revalidate: 60 });
    if (!data) return DEFAULT_PUBLIC_SETTINGS;
    const merged = { ...DEFAULT_PUBLIC_SETTINGS };
    for (const key of Object.keys(DEFAULT_PUBLIC_SETTINGS) as (keyof PublicSettings)[]) {
      if (typeof data[key] === "string") merged[key] = data[key];
    }
    return merged;
  } catch {
    return DEFAULT_PUBLIC_SETTINGS;
  }
}

export function formatPrice(settings: PublicSettings, amount: number): string {
  const sym = settings["store.currency_symbol"] || "₹";
  const pos = settings["store.currency_position"];
  const formatted = amount.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return pos === "AFTER" ? `${formatted}${sym}` : `${sym}${formatted}`;
}
