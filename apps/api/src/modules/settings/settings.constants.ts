/**
 * Keys the admin UI may read/write. The Settings table also holds internal rows (order sequence counters,
 * guest-cart coupon codes), which must never be exposed or overwritten through this API.
 */
import { WHATSAPP_KEYS, WHATSAPP_SECRET_KEYS } from "../whatsapp/whatsapp-config.service";
import { PROVIDER_KEYS } from "../../common/providers/provider-keys";
import { isSensitiveKey } from "../../common/security/sensitive-keys";
import { INTEGRATION_KEYS, INTEGRATION_SECRET_KEYS } from "../integrations/integrations.constants";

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
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

/** Write-only: never returned by GET (masked instead) and never written to the audit log. */
export const SECRET_KEYS: readonly SettingKey[] = ["payment.razorpay_key_secret", "payment.razorpay_webhook_secret", ...INTEGRATION_SECRET_KEYS, ...WHATSAPP_SECRET_KEYS, ...PROVIDER_KEYS.filter(isSensitiveKey)];
export const SECRET_MASK = "••••••••";
