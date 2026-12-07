/**
 * Keys the admin UI may read/write. The Settings table also holds internal rows (order sequence counters,
 * guest-cart coupon codes), which must never be exposed or overwritten through this API.
 */
import { WHATSAPP_KEYS, WHATSAPP_SECRET_KEYS } from "../whatsapp/whatsapp-config.service";
import { PROVIDER_KEYS } from "../../common/providers/provider-keys";
import { isSensitiveKey } from "../../common/security/sensitive-keys";
import { INTEGRATION_KEYS, INTEGRATION_SECRET_KEYS } from "../integrations/integrations.constants";

/** Settings-page keys added with the expanded Settings tabs (store/brand/seo/checkout/shipping/payment/tax/email/products/orders/social/policies/analytics/signup). */
export const EXTENDED_KEYS = [
  // store
  "store.tagline", "store.description", "store.whatsapp_number", "store.gstin", "store.pan",
  "store.address_line1", "store.address_line2", "store.city", "store.state", "store.pincode", "store.country",
  "store.timezone", "store.currency_symbol", "store.currency_position", "store.date_format", "store.status", "store.maintenance_msg",
  // branding
  "brand.favicon_url", "brand.logo_dark_url", "brand.og_image_url", "brand.watermark_url", "brand.watermark_enabled", "brand.watermark_opacity", "brand.watermark_position", "brand.primary_color", "brand.accent_color",
  // seo (seo.google_verification / seo.bing_verification are shared with the SEO module's own settings page: same rows)
  "seo.title_template", "seo.description_template", "seo.title_separator", "seo.google_verification", "seo.bing_verification", "seo.og_locale", "seo.twitter_card", "seo.twitter_site",
  "seo.sitemap_include_products", "seo.sitemap_include_categories", "seo.sitemap_include_blogs", "seo.robots_txt_extra",
  // checkout
  "checkout.guest_checkout_enabled", "checkout.order_notes_enabled", "checkout.min_order_value", "checkout.terms_required", "checkout.terms_page_url",
  "checkout.cart_reserve_minutes", "checkout.auto_cancel_unpaid_minutes", "checkout.show_gift_message_field", "checkout.pickup_enabled", "checkout.pickup_address",
  // shipping (shipping.cod_enabled is the same row the shipping module already reads)
  "shipping.origin_address_line1", "shipping.origin_address_line2", "shipping.origin_city", "shipping.origin_state", "shipping.origin_pincode", "shipping.origin_country",
  "shipping.free_shipping_label", "shipping.cod_enabled", "shipping.cod_min_order_value", "shipping.cod_max_order_value", "shipping.cod_extra_charge", "shipping.cod_extra_charge_label", "shipping.cod_unavailable_pincodes",
  "shipping.estimated_days_min", "shipping.estimated_days_max", "shipping.delivery_message_template", "shipping.dispatch_cutoff_time",
  "shipping.return_window_days", "shipping.return_reasons", "shipping.refund_processing_days",
  "shipping.shiprocket_enabled", "shipping.shiprocket_auto_create_shipment", "shipping.shiprocket_track_page_url",
  // payment (credentials stay in PROVIDER_KEYS)
  "payment.upi_id", "payment.bank_account_name", "payment.bank_account_number", "payment.bank_ifsc", "payment.bank_name",
  "payment.cod_enabled", "payment.wallet_enabled", "payment.order_id_prefix", "payment.invoice_prefix", "payment.payment_timeout_minutes",
  // tax
  "tax.tax_enabled", "tax.prices_inclusive_of_tax", "tax.display_prices_with_tax", "tax.tax_on_shipping", "tax.default_tax_rate", "tax.show_gstin_on_invoice", "tax.round_tax", "tax.category_slabs",
  // email
  "email.sender_name", "email.sender_email", "email.reply_to", "email.smtp_host", "email.smtp_port", "email.smtp_secure", "email.smtp_username", "email.smtp_password",
  "email.order_confirmation_enabled", "email.order_shipped_enabled", "email.order_delivered_enabled", "email.order_cancelled_enabled", "email.order_refunded_enabled", "email.welcome_email_enabled",
  "email.review_request_enabled", "email.review_request_delay_days", "email.admin_new_order_enabled", "email.admin_new_order_recipients",
  "email.admin_low_stock_enabled", "email.admin_low_stock_recipients", "email.abandoned_cart_enabled", "email.abandoned_cart_delay_minutes",
  // products
  "products.per_page", "products.default_sort", "products.show_out_of_stock", "products.show_stock_count", "products.low_stock_threshold",
  "products.reviews_enabled", "products.review_moderation", "products.allow_guest_reviews", "products.verified_purchase_only",
  "products.wishlist_enabled", "products.compare_enabled", "products.recently_viewed_enabled", "products.image_quality", "products.image_webp_enabled",
  "products.inventory_tracking_enabled", "products.oversell_allowed", "products.low_stock_notify_threshold", "products.low_stock_notify_email",
  // orders
  "orders.auto_complete_on_delivery", "orders.invoice_number_reset_yearly", "orders.show_tax_on_invoice", "orders.invoice_footer_text", "orders.thank_you_message",
  "orders.refund_to_wallet_enabled", "orders.partial_refund_enabled",
  // social
  "social.facebook_url", "social.instagram_url", "social.twitter_url", "social.youtube_url", "social.pinterest_url", "social.linkedin_url",
  "social.whatsapp_number", "social.show_whatsapp_widget", "social.share_buttons_enabled",
  // legal policies
  "policies.privacy_policy", "policies.terms_of_service", "policies.refund_return_policy", "policies.shipping_policy", "policies.cookie_policy",
  // analytics (storefront tags; integration.meta_pixel_id is the server-side CAPI one)
  "analytics.ga4_id", "analytics.gtm_id", "analytics.facebook_pixel_id", "analytics.hotjar_id", "analytics.clarity_id", "analytics.custom_head_scripts", "analytics.custom_body_end_scripts",
  // ad-spend currency conversion (ROAS / ROI reports)
  "ads.usd_inr_rate", "ads.currency_meta", "ads.currency_google", "ads.currency_tiktok", "ads.currency_pinterest",
  // signup form builder
  "signup.form_schema", "signup.email_verify_required", "signup.phone_otp_required",
] as const;

export const SETTING_KEYS = [
  "store.name", "store.currency", "store.support_email", "store.support_phone", "store.logo_url",
  "shipping.flat_rate", "shipping.free_above",
  "payment.razorpay_key_id", "payment.razorpay_key_secret", "payment.razorpay_webhook_secret",
  "general.storefront_url",
  "admin.alert_phone",
  "testimonial.homepage_days", "testimonial.min_rating_to_feature", "testimonial.max_homepage_count",
  "mobile.min_app_version", "mobile.maintenance_mode",
  ...INTEGRATION_KEYS,
  ...WHATSAPP_KEYS,
  ...PROVIDER_KEYS,
  ...EXTENDED_KEYS,
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

/** Write-only: never returned by GET (masked instead) and never written to the audit log. */
export const SECRET_KEYS: readonly SettingKey[] = ["payment.razorpay_key_secret", "payment.razorpay_webhook_secret", ...INTEGRATION_SECRET_KEYS, ...WHATSAPP_SECRET_KEYS, ...PROVIDER_KEYS.filter(isSensitiveKey), "email.smtp_password"];
export const SECRET_MASK = "••••••••";

const BOOL = ["true", "false"] as const;
/** Exact (case-sensitive) allowed values. Empty string always means "unset / use the default". */
export const SETTING_ENUMS: Record<string, readonly string[]> = {
  "ads.currency_meta": ["INR", "USD"], "ads.currency_google": ["INR", "USD"], "ads.currency_tiktok": ["INR", "USD"], "ads.currency_pinterest": ["INR", "USD"],
  "store.currency_position": ["BEFORE", "AFTER"],
  "store.status": ["OPEN", "MAINTENANCE", "CLOSED"],
  "brand.watermark_enabled": BOOL,
  "brand.watermark_position": ["TOP_LEFT", "TOP_RIGHT", "BOTTOM_LEFT", "BOTTOM_RIGHT", "CENTER"],
  "seo.twitter_card": ["summary", "summary_large_image"],
  "seo.sitemap_include_products": BOOL, "seo.sitemap_include_categories": BOOL, "seo.sitemap_include_blogs": BOOL,
  "checkout.guest_checkout_enabled": BOOL, "checkout.order_notes_enabled": BOOL, "checkout.terms_required": BOOL, "checkout.show_gift_message_field": BOOL, "checkout.pickup_enabled": BOOL,
  "shipping.cod_enabled": BOOL, "shipping.shiprocket_enabled": BOOL, "shipping.shiprocket_auto_create_shipment": BOOL,
  "payment.cod_enabled": BOOL, "payment.wallet_enabled": BOOL,
  "tax.tax_enabled": BOOL, "tax.prices_inclusive_of_tax": BOOL, "tax.display_prices_with_tax": BOOL, "tax.tax_on_shipping": BOOL, "tax.show_gstin_on_invoice": BOOL, "tax.round_tax": ["ROUND", "FLOOR", "CEIL"],
  "email.smtp_secure": ["STARTTLS", "SSL", "NONE"],
  "email.order_confirmation_enabled": BOOL, "email.order_shipped_enabled": BOOL, "email.order_delivered_enabled": BOOL, "email.order_cancelled_enabled": BOOL, "email.order_refunded_enabled": BOOL,
  "email.welcome_email_enabled": BOOL, "email.review_request_enabled": BOOL, "email.admin_new_order_enabled": BOOL, "email.admin_low_stock_enabled": BOOL, "email.abandoned_cart_enabled": BOOL,
  "products.default_sort": ["newest", "price_asc", "price_desc", "popularity", "rating"],
  "products.show_stock_count": ["EXACT", "IN_STOCK_ONLY", "HIDE"],
  "products.review_moderation": ["AUTO_APPROVE", "MANUAL"],
  "products.show_out_of_stock": BOOL, "products.reviews_enabled": BOOL, "products.allow_guest_reviews": BOOL, "products.verified_purchase_only": BOOL, "products.wishlist_enabled": BOOL,
  "products.compare_enabled": BOOL, "products.recently_viewed_enabled": BOOL, "products.image_webp_enabled": BOOL, "products.inventory_tracking_enabled": BOOL, "products.oversell_allowed": BOOL,
  "orders.auto_complete_on_delivery": BOOL, "orders.invoice_number_reset_yearly": BOOL, "orders.show_tax_on_invoice": BOOL, "orders.refund_to_wallet_enabled": BOOL, "orders.partial_refund_enabled": BOOL,
  "social.show_whatsapp_widget": BOOL, "social.share_buttons_enabled": BOOL,
  "signup.email_verify_required": BOOL, "signup.phone_otp_required": BOOL,
};

/** Non-negative numbers ("" = unset). Replaces the old blanket "every shipping.* value is numeric" rule, which would reject the new text/boolean shipping keys. */
export const NUMERIC_KEYS: readonly string[] = [
  "shipping.flat_rate", "shipping.free_above", "shipping.cod_min_order_value", "shipping.cod_max_order_value", "shipping.cod_extra_charge",
  "shipping.estimated_days_min", "shipping.estimated_days_max", "shipping.return_window_days", "shipping.refund_processing_days",
  "checkout.min_order_value", "checkout.cart_reserve_minutes", "checkout.auto_cancel_unpaid_minutes", "payment.payment_timeout_minutes",
  "tax.default_tax_rate", "email.smtp_port", "email.review_request_delay_days", "email.abandoned_cart_delay_minutes",
  "ads.usd_inr_rate",
  "products.per_page", "products.low_stock_threshold", "products.low_stock_notify_threshold", "products.image_quality", "brand.watermark_opacity",
];
/** Numeric keys with an upper bound. */
export const NUMERIC_MAX: Record<string, number> = { "brand.watermark_opacity": 100, "products.image_quality": 100, "tax.default_tax_rate": 100, "email.smtp_port": 65535 };
export const NUMERIC_MIN: Record<string, number> = { "ads.usd_inr_rate": 1, "products.image_quality": 50, "products.per_page": 1 };

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
/** Extra per-key format checks; return an error message or null. */
export const FORMAT_RULES: Record<string, (v: string) => string | null> = {
  "brand.primary_color": (v) => (HEX.test(v) ? null : "must be a hex colour like #FF6600"),
  "brand.accent_color": (v) => (HEX.test(v) ? null : "must be a hex colour like #FF6600"),
  "shipping.dispatch_cutoff_time": (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? null : "must be HH:MM (24-hour), e.g. 15:00"),
  "tax.category_slabs": (v) => {
    try {
      const a = JSON.parse(v) as unknown;
      if (!Array.isArray(a)) return "must be a JSON array";
      return a.every((x) => x && typeof x === "object" && typeof (x as { category?: unknown }).category === "string" && Number.isFinite(Number((x as { rate?: unknown }).rate)) && Number((x as { rate?: unknown }).rate) >= 0 && Number((x as { rate?: unknown }).rate) <= 100) ? null : 'each slab needs a "category" and a "rate" between 0 and 100';
    } catch { return "must be valid JSON"; }
  },
  "store.whatsapp_number": (v) => (/^\+?\d{8,15}$/.test(v) ? null : "must be 8-15 digits"),
  "social.whatsapp_number": (v) => (/^\+?\d{8,15}$/.test(v) ? null : "must be 8-15 digits"),
};

const DEFAULT_MAX = 500;
/** Max length per key (default 500). */
export function maxLengthFor(key: string): number {
  if (key === "signup.form_schema") return 20_000;
  if (key.startsWith("policies.")) return 50_000;
  if (key === "analytics.custom_head_scripts" || key === "analytics.custom_body_end_scripts") return 5_000;
  if (key.endsWith("_slabs") || key.endsWith("_schema")) return 5_000;
  if (key === "orders.invoice_footer_text") return 1_000;
  // newline-separated lists / free text that legitimately exceed 500 chars
  if (["shipping.cod_unavailable_pincodes", "shipping.return_reasons", "seo.robots_txt_extra", "checkout.pickup_address"].includes(key)) return 5_000;
  return DEFAULT_MAX;
}

/** Keys the storefront may read without auth. Never contains a SECRET_KEY, an email.* value or a payment/bank detail. */
export const PUBLIC_SETTING_KEYS: readonly SettingKey[] = [
  "store.name", "store.tagline", "store.description", "store.currency", "store.currency_symbol", "store.currency_position", "store.date_format", "store.timezone", "store.support_email", "store.support_phone",
  "store.logo_url", "store.whatsapp_number", "store.status", "store.maintenance_msg",
  "brand.favicon_url", "brand.logo_dark_url", "brand.og_image_url", "brand.primary_color", "brand.accent_color",
  "seo.title_template", "seo.description_template", "seo.title_separator", "seo.og_locale", "seo.twitter_card", "seo.twitter_site",
  "social.facebook_url", "social.instagram_url", "social.twitter_url", "social.youtube_url", "social.pinterest_url", "social.linkedin_url", "social.whatsapp_number", "social.show_whatsapp_widget", "social.share_buttons_enabled",
  "analytics.ga4_id", "analytics.gtm_id", "analytics.facebook_pixel_id", "analytics.hotjar_id", "analytics.clarity_id", "analytics.custom_head_scripts", "analytics.custom_body_end_scripts",
  "signup.form_schema", "signup.email_verify_required", "signup.phone_otp_required",
  "checkout.guest_checkout_enabled", "checkout.order_notes_enabled", "checkout.min_order_value", "checkout.terms_required", "checkout.terms_page_url", "checkout.show_gift_message_field",
];
