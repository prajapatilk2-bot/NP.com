/**
 * Keys the admin UI may read/write. The Settings table also holds internal rows (order sequence counters,
 * guest-cart coupon codes), which must never be exposed or overwritten through this API.
 */
export const SETTING_KEYS = [
  "store.name", "store.currency", "store.support_email", "store.support_phone", "store.logo_url",
  "shipping.flat_rate", "shipping.free_above",
  "payment.razorpay_key_id", "payment.razorpay_key_secret", "payment.razorpay_webhook_secret",
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

/** Write-only: never returned by GET (masked instead) and never written to the audit log. */
export const SECRET_KEYS: readonly SettingKey[] = ["payment.razorpay_key_secret", "payment.razorpay_webhook_secret"];
export const SECRET_MASK = "••••••••";
