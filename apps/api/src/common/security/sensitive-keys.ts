/**
 * Settings keys whose values are encrypted at rest (AES-256-GCM) and masked over HTTP.
 * Pattern based so provider-scoped keys (shipping.provider.{id}.password, admin.totp_secret.{adminId}) are covered.
 */
const SENSITIVE =
  /^(payment\.razorpay_(key_secret|webhook_secret)|integration\.[a-z0-9_]*(token|secret|label|api_key)|whatsapp\.(access_token|webhook_verify_token|app_secret)|shipping\.provider\..+\.(password|webhook_secret|api_key|auth_header|token|secret)|admin\.totp_secret\..+)$/;

export const isSensitiveKey = (key: string): boolean => SENSITIVE.test(key);
