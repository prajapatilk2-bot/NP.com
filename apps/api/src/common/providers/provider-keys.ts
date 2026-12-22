/**
 * Settings keys for the payment-gateway / SMS / WhatsApp-provider layers. Every credential here is AES-256-GCM encrypted at rest
 * (see common/security/sensitive-keys.ts) and masked over HTTP; non-credential selectors/ids are stored plain.
 */
export const PAYMENT_GATEWAYS = ["razorpay", "cashfree", "payu", "ccavenue"] as const;
export type PaymentGatewayId = (typeof PAYMENT_GATEWAYS)[number];
export const SMS_PROVIDERS = ["msg91", "fast2sms", "twilio", "disabled"] as const;
export type SmsProviderId = (typeof SMS_PROVIDERS)[number];
export const WHATSAPP_PROVIDERS = ["meta", "aisensy", "wati", "interakt"] as const;
export type WhatsAppProviderId = (typeof WHATSAPP_PROVIDERS)[number];

/** Order events that can trigger an SMS. The DLT template id for each is configured per provider. */
export const SMS_EVENTS = ["order_confirmed", "order_shipped", "order_ofd", "order_delivered", "cod_reminder"] as const;
export type SmsEvent = (typeof SMS_EVENTS)[number];

export const PROVIDER_KEYS = [
  "payment.active_gateway", "payment.fallback_gateway",
  "payment.cashfree_app_id", "payment.cashfree_secret_key", "payment.cashfree_webhook_secret", "payment.cashfree_env",
  "payment.payu_merchant_key", "payment.payu_merchant_salt", "payment.payu_env",
  "payment.ccavenue_merchant_id", "payment.ccavenue_access_code", "payment.ccavenue_working_key", "payment.ccavenue_env",
  "sms.active_provider",
  "sms.msg91_auth_key", "sms.msg91_sender_id", "sms.msg91_otp_template_id", ...SMS_EVENTS.map((e) => `sms.msg91_tpl_${e}` as const),
  "sms.fast2sms_api_key", "sms.fast2sms_sender_id", ...SMS_EVENTS.map((e) => `sms.fast2sms_tpl_${e}` as const),
  "sms.twilio_account_sid", "sms.twilio_auth_token", "sms.twilio_phone_number",
  "whatsapp.active_provider", "whatsapp.aisensy_api_key", "whatsapp.wati_api_token", "whatsapp.wati_endpoint", "whatsapp.interakt_api_key",
] as const;
export type ProviderKey = (typeof PROVIDER_KEYS)[number];

/** AiSensy maps our template name to a campaign name: whatsapp.aisensy_<templateName>_campaign (dynamic, non-secret). */
export const AISENSY_CAMPAIGN_KEY = /^whatsapp\.aisensy_[a-z0-9_]{1,60}_campaign$/;
export const aisensyCampaignKey = (templateName: string) => `whatsapp.aisensy_${templateName}_campaign`;

/** Allowed values for the selector / environment keys (validated on write). */
export const ENUM_KEYS: Record<string, readonly string[]> = {
  "payment.active_gateway": PAYMENT_GATEWAYS,
  /** Used when the active gateway has no keys or fails to create the payment order. "none" = no fallback. */
  "payment.fallback_gateway": [...PAYMENT_GATEWAYS, "none"],
  "payment.cashfree_env": ["sandbox", "production"],
  "payment.payu_env": ["test", "production"],
  "payment.ccavenue_env": ["test", "production"],
  "sms.active_provider": SMS_PROVIDERS,
  "whatsapp.active_provider": WHATSAPP_PROVIDERS,
};

/** Env-var fallback name: CASHFREE_APP_ID for payment.cashfree_app_id; PAYMENT_ACTIVE_GATEWAY for the selectors. */
export function envNameFor(key: string): string {
  const [cat = "", rest = ""] = key.split(".");
  return rest.startsWith("active_") ? `${cat}_${rest}`.toUpperCase() : rest.toUpperCase();
}
