/**
 * Settings keys whose values are encrypted at rest (AES-256-GCM) and masked over HTTP.
 * Pattern based so provider-scoped keys (shipping.provider.{id}.password, admin.totp_secret.{adminId}) are covered.
 */
const SENSITIVE =
  /^(payment\.(razorpay_(key_secret|webhook_secret)|cashfree_(app_id|secret_key|webhook_secret)|payu_(merchant_key|merchant_salt)|ccavenue_(merchant_id|access_code|working_key))|sms\.(msg91_auth_key|fast2sms_api_key|twilio_(account_sid|auth_token))|whatsapp\.(aisensy_api_key|wati_api_token|interakt_api_key)|integration\.[a-z0-9_]*(token|secret|label|api_key)|whatsapp\.(access_token|webhook_verify_token|app_secret)|shipping\.provider\..+\.(password|webhook_secret|api_key|auth_header|token|secret)|admin\.totp_secret\..+|email\.smtp_password)$/;

export const isSensitiveKey = (key: string): boolean => SENSITIVE.test(key);
