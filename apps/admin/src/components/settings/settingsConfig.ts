/** Declarative definition of the Settings page. `defaultValue` is only what the UI shows for an unset key (nothing is written until edited). */
export type FieldKind = "text" | "email" | "tel" | "url" | "number" | "textarea" | "html" | "select" | "bool" | "image" | "color" | "time" | "secret";
export interface FieldDef {
  key: string; label: string; kind?: FieldKind; hint?: string; options?: { value: string; label: string }[]; defaultValue?: string; rows?: number; placeholder?: string;
  /** image fields */
  maxBytes?: number; imageHint?: string; allowIco?: boolean;
}
export interface TabDef { id: string; label: string; description?: string; fields?: FieldDef[]; custom?: "signup"; note?: string }

const opts = (...v: string[]) => v.map((x) => ({ value: x, label: x.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) }));
const o = (pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));
const bool = (key: string, label: string, defaultValue = "false", hint?: string): FieldDef => ({ key, label, kind: "bool", defaultValue, hint });
const MB2 = 2 * 1024 * 1024;

export const TABS: TabDef[] = [
  { id: "store", label: "Store", description: "Business identity, address and display formats.", fields: [
    { key: "store.name", label: "Store name" }, { key: "store.tagline", label: "Tagline" },
    { key: "store.description", label: "Description", kind: "textarea", rows: 3 },
    { key: "store.currency", label: "Currency", hint: "e.g. INR" },
    { key: "store.currency_symbol", label: "Currency symbol", defaultValue: "₹", placeholder: "₹" },
    { key: "store.currency_position", label: "Currency symbol position", kind: "select", options: o([["BEFORE", "Before the amount (₹100)"], ["AFTER", "After the amount (100₹)"]]), defaultValue: "BEFORE" },
    { key: "store.date_format", label: "Date format", defaultValue: "DD/MM/YYYY", placeholder: "DD/MM/YYYY" },
    { key: "store.timezone", label: "Timezone", defaultValue: "Asia/Kolkata", placeholder: "Asia/Kolkata" },
    { key: "store.support_email", label: "Support email", kind: "email" }, { key: "store.support_phone", label: "Support phone", kind: "tel" },
    { key: "store.whatsapp_number", label: "Business WhatsApp number", kind: "tel", hint: "Digits with country code, e.g. 919876543210" },
    { key: "store.logo_url", label: "Logo", kind: "image", maxBytes: MB2, imageHint: "PNG/JPG/WebP · transparent PNG recommended · up to 2 MB" },
    { key: "store.gstin", label: "GSTIN" }, { key: "store.pan", label: "PAN" },
    { key: "store.address_line1", label: "Address line 1" }, { key: "store.address_line2", label: "Address line 2" },
    { key: "store.city", label: "City" }, { key: "store.state", label: "State" }, { key: "store.pincode", label: "Pincode" }, { key: "store.country", label: "Country" },
    { key: "store.status", label: "Store status", kind: "select", options: o([["OPEN", "Open"], ["MAINTENANCE", "Maintenance mode"], ["CLOSED", "Closed"]]), defaultValue: "OPEN" },
    { key: "store.maintenance_msg", label: "Maintenance / closed message", kind: "textarea", rows: 2 },
  ] },
  { id: "branding", label: "Branding", description: "Logos, social image, watermark and brand colours.", fields: [
    { key: "brand.favicon_url", label: "Favicon", kind: "image", maxBytes: 512 * 1024, allowIco: true, imageHint: "Square · ICO/PNG · 512×512 px recommended · up to 512 KB" },
    { key: "brand.logo_dark_url", label: "Dark-mode logo (optional)", kind: "image", maxBytes: MB2, imageHint: "PNG/JPG/WebP · up to 2 MB" },
    { key: "brand.og_image_url", label: "Default social share image", kind: "image", maxBytes: MB2, imageHint: "1200×630 px · PNG/JPG · up to 2 MB" },
    { key: "brand.watermark_url", label: "Product image watermark", kind: "image", maxBytes: MB2, imageHint: "Transparent PNG · up to 2 MB" },
    bool("brand.watermark_enabled", "Apply watermark to product images"),
    { key: "brand.watermark_opacity", label: "Watermark opacity (0–100)", kind: "number", defaultValue: "30" },
    { key: "brand.watermark_position", label: "Watermark position", kind: "select", options: opts("TOP_LEFT", "TOP_RIGHT", "BOTTOM_LEFT", "BOTTOM_RIGHT", "CENTER"), defaultValue: "BOTTOM_RIGHT" },
    { key: "brand.primary_color", label: "Primary colour", kind: "color", defaultValue: "#FF6600" }, { key: "brand.accent_color", label: "Accent colour", kind: "color" },
  ] },
  { id: "seo", label: "SEO", description: "Title and description templates, verification and sitemap.", fields: [
    { key: "seo.title_template", label: "Title template", hint: "Tokens: {store_name} {product_name} {category_name}", placeholder: "{product_name} {sep} {store_name}" },
    { key: "seo.description_template", label: "Description template", kind: "textarea", rows: 2, hint: "Same tokens as the title template" },
    { key: "seo.title_separator", label: "Title separator", defaultValue: "|" },
    { key: "seo.google_verification", label: "Google Search Console verification" }, { key: "seo.bing_verification", label: "Bing Webmaster verification" },
    { key: "seo.og_locale", label: "Open Graph locale", defaultValue: "en_IN" },
    { key: "seo.twitter_card", label: "Twitter card", kind: "select", options: o([["summary", "Summary"], ["summary_large_image", "Summary with large image"]]), defaultValue: "summary_large_image" },
    { key: "seo.twitter_site", label: "Twitter @handle", placeholder: "@nutropact" },
    bool("seo.sitemap_include_products", "Sitemap: include products", "true"), bool("seo.sitemap_include_categories", "Sitemap: include categories", "true"), bool("seo.sitemap_include_blogs", "Sitemap: include blog posts", "true"),
    { key: "seo.robots_txt_extra", label: "Extra robots.txt lines", kind: "textarea", rows: 4, hint: "Appended to robots.txt" },
  ] },
  { id: "checkout", label: "Checkout", fields: [
    bool("checkout.guest_checkout_enabled", "Allow guest checkout", "true"), bool("checkout.order_notes_enabled", "Show order notes field", "true"),
    { key: "checkout.min_order_value", label: "Minimum order value (₹)", kind: "number", hint: "0 = no minimum" },
    bool("checkout.terms_required", "Require accepting terms"), { key: "checkout.terms_page_url", label: "Terms page URL", kind: "url" },
    { key: "checkout.cart_reserve_minutes", label: "Reserve cart stock for (minutes)", kind: "number", hint: "0 = off" },
    { key: "checkout.auto_cancel_unpaid_minutes", label: "Auto-cancel unpaid orders after (minutes)", kind: "number", hint: "0 = off" },
    bool("checkout.show_gift_message_field", "Show gift message field"), bool("checkout.pickup_enabled", "Allow store pickup"),
    { key: "checkout.pickup_address", label: "Pickup address", kind: "textarea", rows: 3 },
  ] },
  { id: "shipping", label: "Shipping", fields: [
    { key: "shipping.flat_rate", label: "Flat rate (₹)", kind: "number", hint: "Charged below the free-shipping threshold. Leave blank for free shipping." },
    { key: "shipping.free_above", label: "Free shipping above (₹)", kind: "number" }, { key: "shipping.free_shipping_label", label: "Free shipping label" },
    { key: "shipping.origin_address_line1", label: "Origin address line 1" }, { key: "shipping.origin_address_line2", label: "Origin address line 2" },
    { key: "shipping.origin_city", label: "Origin city" }, { key: "shipping.origin_state", label: "Origin state" }, { key: "shipping.origin_pincode", label: "Origin pincode" }, { key: "shipping.origin_country", label: "Origin country" },
    bool("shipping.cod_enabled", "Cash on delivery enabled", "true", "The same switch as Shipping → Settings; checkout reads it."),
    { key: "shipping.cod_min_order_value", label: "COD minimum order (₹)", kind: "number" }, { key: "shipping.cod_max_order_value", label: "COD maximum order (₹)", kind: "number" },
    { key: "shipping.cod_extra_charge", label: "COD extra charge (₹)", kind: "number" }, { key: "shipping.cod_extra_charge_label", label: "COD extra charge label" },
    { key: "shipping.cod_unavailable_pincodes", label: "COD unavailable pincodes", kind: "textarea", rows: 4, hint: "One per line" },
    { key: "shipping.estimated_days_min", label: "Estimated delivery: min days", kind: "number" }, { key: "shipping.estimated_days_max", label: "Estimated delivery: max days", kind: "number" },
    { key: "shipping.delivery_message_template", label: "Delivery message template", placeholder: "Delivered in {min}-{max} days" },
    { key: "shipping.dispatch_cutoff_time", label: "Same-day dispatch cut-off", kind: "time", hint: "24-hour HH:MM, e.g. 15:00" },
    { key: "shipping.return_window_days", label: "Return window (days)", kind: "number" },
    { key: "shipping.return_reasons", label: "Return reasons", kind: "textarea", rows: 4, hint: "One per line" },
    { key: "shipping.refund_processing_days", label: "Refund processing time (days)", kind: "number" },
    bool("shipping.shiprocket_enabled", "Shiprocket enabled"), bool("shipping.shiprocket_auto_create_shipment", "Auto-create Shiprocket shipments"),
    { key: "shipping.shiprocket_track_page_url", label: "Tracking page URL", kind: "url" },
  ] },
  { id: "payment", label: "Payment", fields: [
    { key: "payment.razorpay_key_id", label: "Razorpay Key ID" }, { key: "payment.razorpay_key_secret", label: "Razorpay Key Secret", kind: "secret" }, { key: "payment.razorpay_webhook_secret", label: "Razorpay Webhook Secret", kind: "secret" },
    { key: "payment.upi_id", label: "UPI ID (VPA)" },
    { key: "payment.bank_account_name", label: "Bank account name" }, { key: "payment.bank_account_number", label: "Bank account number" }, { key: "payment.bank_ifsc", label: "IFSC" }, { key: "payment.bank_name", label: "Bank name" },
    bool("payment.cod_enabled", "Cash on delivery (payment setting)", "true"), bool("payment.wallet_enabled", "Wallet payments"),
    { key: "payment.order_id_prefix", label: "Order number prefix", defaultValue: "NP", hint: "Display only for now: order numbers are still generated as NP-YYYYMMDD-NNNNN." },
    { key: "payment.invoice_prefix", label: "Invoice prefix", defaultValue: "INV" },
    { key: "payment.payment_timeout_minutes", label: "Payment timeout (minutes)", kind: "number", defaultValue: "15" },
  ], note: "Payment gateway credentials (Cashfree, PayU, CCAvenue, active gateway) live under Integrations." },
  { id: "tax", label: "Tax", fields: [
    bool("tax.tax_enabled", "Enable tax"), bool("tax.prices_inclusive_of_tax", "Prices include tax", "true"), bool("tax.display_prices_with_tax", "Show prices with tax", "true"),
    bool("tax.tax_on_shipping", "Charge tax on shipping"), { key: "tax.default_tax_rate", label: "Default tax rate (%)", kind: "number", defaultValue: "18" },
    bool("tax.show_gstin_on_invoice", "Show GSTIN on invoice", "true"),
    { key: "tax.round_tax", label: "Tax rounding", kind: "select", options: opts("ROUND", "FLOOR", "CEIL"), defaultValue: "ROUND" },
    { key: "tax.category_slabs", label: "Category tax slabs (JSON)", kind: "textarea", rows: 6, placeholder: '[{ "category": "Supplements", "hsn": "2106", "rate": 18 }]', hint: 'JSON array of { "category", "hsn", "rate" }' },
  ], note: "Tax is not applied to orders yet (checkout still treats prices as tax-inclusive); these values are stored for the upcoming GST work." },
  { id: "email", label: "Email", fields: [
    { key: "email.sender_name", label: "Sender name" }, { key: "email.sender_email", label: "Sender email", kind: "email" }, { key: "email.reply_to", label: "Reply-to", kind: "email" },
    { key: "email.smtp_host", label: "SMTP host" }, { key: "email.smtp_port", label: "SMTP port", kind: "number", placeholder: "587" },
    { key: "email.smtp_secure", label: "SMTP security", kind: "select", options: o([["STARTTLS", "STARTTLS (587)"], ["SSL", "SSL/TLS (465)"], ["NONE", "None"]]), defaultValue: "STARTTLS" },
    { key: "email.smtp_username", label: "SMTP username" }, { key: "email.smtp_password", label: "SMTP password", kind: "secret" },
    bool("email.order_confirmation_enabled", "Order confirmation email", "true"), bool("email.order_shipped_enabled", "Order shipped email", "true"), bool("email.order_delivered_enabled", "Order delivered email", "true"),
    bool("email.order_cancelled_enabled", "Order cancelled email", "true"), bool("email.order_refunded_enabled", "Order refunded email", "true"), bool("email.welcome_email_enabled", "Welcome email", "true"),
    bool("email.review_request_enabled", "Review request email"), { key: "email.review_request_delay_days", label: "Send review request after (days)", kind: "number" },
    bool("email.admin_new_order_enabled", "Notify admins of new orders"), { key: "email.admin_new_order_recipients", label: "New-order recipients", hint: "Comma-separated emails" },
    bool("email.admin_low_stock_enabled", "Notify admins of low stock"), { key: "email.admin_low_stock_recipients", label: "Low-stock recipients", hint: "Comma-separated emails" },
    bool("email.abandoned_cart_enabled", "Abandoned cart email"), { key: "email.abandoned_cart_delay_minutes", label: "Abandoned cart delay (minutes)", kind: "number" },
  ], note: "Email sending uses the SMTP details above. Today only the signup verification email is sent through it; the other notification switches are stored for upcoming features." },
  { id: "products", label: "Products", fields: [
    { key: "products.per_page", label: "Products per page", kind: "number", defaultValue: "24" },
    { key: "products.default_sort", label: "Default sort", kind: "select", options: o([["newest", "Newest"], ["price_asc", "Price: low to high"], ["price_desc", "Price: high to low"], ["popularity", "Popularity"], ["rating", "Rating"]]), defaultValue: "newest" },
    bool("products.show_out_of_stock", "Show out-of-stock products", "true"),
    { key: "products.show_stock_count", label: "Stock display", kind: "select", options: o([["EXACT", "Exact count"], ["IN_STOCK_ONLY", "In stock / out of stock only"], ["HIDE", "Hide"]]), defaultValue: "IN_STOCK_ONLY" },
    { key: "products.low_stock_threshold", label: "Low-stock threshold", kind: "number", defaultValue: "5" },
    bool("products.reviews_enabled", "Enable reviews", "true"),
    { key: "products.review_moderation", label: "Review moderation", kind: "select", options: o([["AUTO_APPROVE", "Auto-approve"], ["MANUAL", "Manual approval"]]), defaultValue: "MANUAL" },
    bool("products.allow_guest_reviews", "Allow guest reviews"), bool("products.verified_purchase_only", "Verified purchasers only"),
    bool("products.wishlist_enabled", "Wishlist", "true"), bool("products.compare_enabled", "Product compare"), bool("products.recently_viewed_enabled", "Recently viewed", "true"),
    { key: "products.image_quality", label: "Image quality (50–100)", kind: "number", defaultValue: "85" }, bool("products.image_webp_enabled", "Serve WebP images", "true"),
    bool("products.inventory_tracking_enabled", "Track inventory", "true"), bool("products.oversell_allowed", "Allow overselling"),
    { key: "products.low_stock_notify_threshold", label: "Low-stock alert threshold", kind: "number" }, { key: "products.low_stock_notify_email", label: "Low-stock alert email", kind: "email" },
  ] },
  { id: "orders", label: "Orders", fields: [
    bool("orders.auto_complete_on_delivery", "Auto-complete orders on delivery"), bool("orders.invoice_number_reset_yearly", "Reset invoice numbers every year"), bool("orders.show_tax_on_invoice", "Show tax on invoice", "true"),
    { key: "orders.invoice_footer_text", label: "Invoice footer text", kind: "textarea", rows: 4, hint: "Up to 1000 characters" },
    { key: "orders.thank_you_message", label: "Thank-you message", kind: "textarea", rows: 3 },
    bool("orders.refund_to_wallet_enabled", "Allow refunds to wallet"), bool("orders.partial_refund_enabled", "Allow partial refunds", "true"),
  ] },
  { id: "social", label: "Social Media", fields: [
    { key: "social.facebook_url", label: "Facebook URL", kind: "url" }, { key: "social.instagram_url", label: "Instagram URL", kind: "url" }, { key: "social.twitter_url", label: "Twitter / X URL", kind: "url" },
    { key: "social.youtube_url", label: "YouTube URL", kind: "url" }, { key: "social.pinterest_url", label: "Pinterest URL", kind: "url" }, { key: "social.linkedin_url", label: "LinkedIn URL", kind: "url" },
    { key: "social.whatsapp_number", label: "WhatsApp chat number", kind: "tel", hint: "Digits with country code" },
    bool("social.show_whatsapp_widget", "Show WhatsApp chat widget"), bool("social.share_buttons_enabled", "Show share buttons", "true"),
  ] },
  { id: "policies", label: "Legal Policies", description: "HTML shown on the policy pages (up to 50,000 characters each).", fields: [
    { key: "policies.privacy_policy", label: "Privacy policy", kind: "html", rows: 10 }, { key: "policies.terms_of_service", label: "Terms of service", kind: "html", rows: 10 },
    { key: "policies.refund_return_policy", label: "Refund & return policy", kind: "html", rows: 10 }, { key: "policies.shipping_policy", label: "Shipping policy", kind: "html", rows: 10 },
    { key: "policies.cookie_policy", label: "Cookie policy", kind: "html", rows: 10 },
  ], note: "Stored here; the storefront policy pages still show their built-in text until they are switched over." },
  { id: "analytics", label: "Analytics", fields: [
    { key: "analytics.ga4_id", label: "Google Analytics 4 ID", placeholder: "G-XXXXXXXXXX" }, { key: "analytics.gtm_id", label: "Google Tag Manager ID", placeholder: "GTM-XXXXXXX" },
    { key: "analytics.facebook_pixel_id", label: "Facebook Pixel ID (storefront)", hint: "Numeric. The server-side Conversions API uses its own ID under Integrations." },
    { key: "analytics.hotjar_id", label: "Hotjar site ID" }, { key: "analytics.clarity_id", label: "Microsoft Clarity ID" },
    { key: "ads.usd_inr_rate", label: "USD → INR rate (ad spend)", placeholder: "84", hint: "Used to convert ad-platform spend reported in USD for the ROAS report. Falls back to 84." },
    { key: "ads.currency_meta", label: "Meta ad account currency", kind: "select", options: o([["INR", "INR"], ["USD", "USD (converted at the rate above)"]]), defaultValue: "INR" },
    { key: "ads.currency_google", label: "Google Ads account currency", kind: "select", options: o([["INR", "INR"], ["USD", "USD (converted at the rate above)"]]), defaultValue: "INR" },
    { key: "ads.currency_tiktok", label: "TikTok ad account currency", kind: "select", options: o([["INR", "INR"], ["USD", "USD (converted at the rate above)"]]), defaultValue: "INR" },
    { key: "ads.currency_pinterest", label: "Pinterest ad account currency", kind: "select", options: o([["INR", "INR"], ["USD", "USD (converted at the rate above)"]]), defaultValue: "USD", hint: "Pinterest reports micro-dollars; defaults to USD when unset." },
    { key: "analytics.custom_head_scripts", label: "Custom scripts (in <head>)", kind: "textarea", rows: 6, hint: "Up to 5000 characters" },
    { key: "analytics.custom_body_end_scripts", label: "Custom scripts (end of <body>)", kind: "textarea", rows: 6, hint: "Up to 5000 characters" },
  ], note: "These ids are exposed publicly so the storefront can load the tags; the storefront currently loads tags through Integrations." },
  { id: "signup", label: "Registration Form", description: "Verification rules and the extra fields shown on the customer signup form.", custom: "signup" },
];
export const ALL_SETTING_KEYS = TABS.flatMap((t) => t.fields?.map((f) => f.key) ?? []);
