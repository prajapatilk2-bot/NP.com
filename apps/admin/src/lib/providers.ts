/** Admin UI definition of the three provider categories (selector key, options, credential fields, warnings, guides). */
export interface ProviderField { key: string; label: string; secret?: boolean; hint?: string; options?: { value: string; label: string }[] }
export interface ProviderOption { id: string; label: string; badge?: string; fields: ProviderField[]; warning?: string; note?: string; guide?: { text: string; href: string } }
export interface ProviderCategory {
  id: "payment" | "sms" | "whatsapp";
  title: string;
  blurb: string;
  activeKey: string;
  legend: string;
  options: ProviderOption[];
  testLabel: string;
  saveLabel: string;
}

const SMS_EVENTS: [string, string][] = [["order_confirmed", "Order confirmed"], ["order_shipped", "Order shipped"], ["order_ofd", "Out for delivery"], ["order_delivered", "Order delivered"], ["cod_reminder", "COD reminder"]];
const DLT_NOTE = "TRAI requires DLT registration for transactional SMS in India. Register at your telecom operator’s DLT portal and get template IDs approved before going live.";

export const PAYMENT_CATEGORY: ProviderCategory = {
  id: "payment", title: "Payments", blurb: "The gateway customers pay with. Switching is instant — no deploy needed.", activeKey: "payment.active_gateway", legend: "Active gateway", testLabel: "Save & Test", saveLabel: "Save",
  options: [
    { id: "razorpay", label: "Razorpay", fields: [
      { key: "payment.razorpay_key_id", label: "Key ID" }, { key: "payment.razorpay_key_secret", label: "Key Secret", secret: true }, { key: "payment.razorpay_webhook_secret", label: "Webhook Secret", secret: true },
    ] },
    { id: "cashfree", label: "Cashfree", fields: [
      { key: "payment.cashfree_app_id", label: "App ID", secret: true }, { key: "payment.cashfree_secret_key", label: "Secret Key", secret: true }, { key: "payment.cashfree_webhook_secret", label: "Webhook Secret", secret: true, hint: "Optional — defaults to the Secret Key." },
      { key: "payment.cashfree_env", label: "Environment", options: [{ value: "sandbox", label: "Sandbox" }, { value: "production", label: "Production" }] },
    ] },
    { id: "payu", label: "PayU", fields: [
      { key: "payment.payu_merchant_key", label: "Merchant Key", secret: true }, { key: "payment.payu_merchant_salt", label: "Merchant Salt", secret: true },
      { key: "payment.payu_env", label: "Environment", options: [{ value: "test", label: "Test" }, { value: "production", label: "Production" }] },
    ] },
    { id: "ccavenue", label: "CCAvenue", fields: [
      { key: "payment.ccavenue_merchant_id", label: "Merchant ID", secret: true }, { key: "payment.ccavenue_access_code", label: "Access Code", secret: true }, { key: "payment.ccavenue_working_key", label: "Working Key", secret: true },
      { key: "payment.ccavenue_env", label: "Environment", options: [{ value: "production", label: "Production" }, { value: "test", label: "Test" }] },
    ], warning: "CCAvenue does not support API refunds. Refunds must be processed manually in the CCAvenue merchant dashboard." },
  ],
};

export const SMS_CATEGORY: ProviderCategory = {
  id: "sms", title: "SMS", blurb: "OTP and order-update SMS. If SMS is disabled or not configured, OTPs fall back to WhatsApp (and the fallback is logged).", activeKey: "sms.active_provider", legend: "Active provider", testLabel: "Test SMS", saveLabel: "Save",
  options: [
    { id: "msg91", label: "MSG91", badge: "Recommended — DLT compliant", note: DLT_NOTE, fields: [
      { key: "sms.msg91_auth_key", label: "Auth Key", secret: true }, { key: "sms.msg91_sender_id", label: "Sender ID" }, { key: "sms.msg91_otp_template_id", label: "OTP Template ID" },
      ...SMS_EVENTS.map(([e, l]) => ({ key: `sms.msg91_tpl_${e}`, label: `${l} — Flow/Template ID` })),
    ] },
    { id: "fast2sms", label: "Fast2SMS", badge: "Cheapest", note: DLT_NOTE, fields: [
      { key: "sms.fast2sms_api_key", label: "API Key", secret: true }, { key: "sms.fast2sms_sender_id", label: "Sender ID" },
      ...SMS_EVENTS.map(([e, l]) => ({ key: `sms.fast2sms_tpl_${e}`, label: `${l} — DLT Template ID` })),
    ] },
    { id: "twilio", label: "Twilio", badge: "International", warning: "Twilio does not support DLT templates, which TRAI requires for transactional SMS in India. Use it for OTPs and international numbers only — order-update SMS are not sent through Twilio.", fields: [
      { key: "sms.twilio_account_sid", label: "Account SID", secret: true }, { key: "sms.twilio_auth_token", label: "Auth Token", secret: true }, { key: "sms.twilio_phone_number", label: "Phone Number", hint: "E.164, e.g. +15551234567" },
    ] },
    { id: "disabled", label: "Disabled", note: "No SMS is sent. OTPs use the WhatsApp fallback.", fields: [] },
  ],
};

export const WHATSAPP_CATEGORY: ProviderCategory = {
  id: "whatsapp", title: "WhatsApp", blurb: "Order updates and alerts. Critical security alerts always fall back to Meta Direct if the selected provider is unavailable.", activeKey: "whatsapp.active_provider", legend: "Active provider", testLabel: "Test WhatsApp", saveLabel: "Save",
  options: [
    { id: "meta", label: "Meta Direct API", fields: [
      { key: "whatsapp.phone_number_id", label: "Phone Number ID" }, { key: "whatsapp.access_token", label: "Access Token", secret: true }, { key: "whatsapp.business_account_id", label: "Business Account ID" },
      { key: "whatsapp.webhook_verify_token", label: "Webhook Verify Token", secret: true }, { key: "whatsapp.app_secret", label: "App Secret", secret: true },
    ] },
    { id: "aisensy", label: "AiSensy", badge: "Easiest to start", fields: [{ key: "whatsapp.aisensy_api_key", label: "API Key", secret: true }],
      note: "AiSensy uses campaign names instead of template IDs. Map each template to its campaign below (blank = the template name).",
      guide: { text: "Get started: aisensy.com (free, no Meta verification needed)", href: "https://aisensy.com" } },
    { id: "wati", label: "Wati", fields: [
      { key: "whatsapp.wati_api_token", label: "API Token", secret: true }, { key: "whatsapp.wati_endpoint", label: "Endpoint", hint: "Your Wati instance, e.g. live-mt-server.wati.io/12345" },
    ], guide: { text: "Get started: wati.io (14-day free trial)", href: "https://wati.io" } },
    { id: "interakt", label: "Interakt", fields: [{ key: "whatsapp.interakt_api_key", label: "API Key", secret: true }],
      guide: { text: "Get started: interakt.ai (1000 free conversations/month)", href: "https://interakt.ai" } },
  ],
};

export const PROVIDER_CATEGORIES = [PAYMENT_CATEGORY, SMS_CATEGORY, WHATSAPP_CATEGORY] as const;
/** AiSensy: our template name → campaign name (dynamic Settings key). */
export const aisensyKey = (templateName: string) => `whatsapp.aisensy_${templateName}_campaign`;
