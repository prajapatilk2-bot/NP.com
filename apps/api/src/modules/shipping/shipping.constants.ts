import type { ShippingProviderType } from "@nutropact/database";

export const Q_AUTOMATION = "shipping-automation";
export const Q_COD = "shipping-cod-confirmation";
export const Q_TRACKING = "shipping-tracking";
export const Q_NDR = "shipping-ndr";

export const HOUR = 3_600_000;
export const MIN = 60_000;

/** Default values for every shipping.* Settings key (the seed writes the same values; these apply if a key was deleted). */
export const SHIPPING_DEFAULTS: Record<string, string> = {
  "shipping.partial_cod_enabled": "true",
  "shipping.partial_cod_type": "fixed",
  "shipping.partial_cod_fixed_amount": "99",
  "shipping.partial_cod_percentage": "10",
  "shipping.partial_cod_label": "Pay ₹{amount} now, rest on delivery",
  "shipping.cod_enabled": "true",
  "shipping.pickup_pincode": "",
  "shipping.default_sla_days": "7",
  "shipping.staff_whatsapp": "",
  "shipping.wallet_low_threshold_pct": "20",
};

/** Credential fields stored in Settings as shipping.provider.{id}.{field}. Never in DB columns. */
export const PROVIDER_FIELDS: Record<ShippingProviderType, { key: string; label: string; secret: boolean }[]> = {
  SHIPROCKET: [
    { key: "email", label: "Email", secret: false },
    { key: "password", label: "Password", secret: true },
    { key: "channel_id", label: "Channel ID (optional)", secret: false },
    { key: "pickup_location", label: "Pickup location name (as in Shiprocket)", secret: false },
    { key: "webhook_secret", label: "Webhook secret", secret: true },
  ],
  DELHIVERY: [
    { key: "api_key", label: "API key", secret: true },
    { key: "base_url", label: "Base URL (staging or production)", secret: false },
    { key: "client_id", label: "Client ID / pickup location name", secret: false },
    { key: "webhook_secret", label: "Webhook secret", secret: true },
  ],
  CUSTOM: [
    { key: "serviceability_url", label: "Serviceability URL", secret: false },
    { key: "create_shipment_url", label: "Create shipment URL", secret: false },
    { key: "tracking_url", label: "Tracking URL ({awb} placeholder or ?awb=)", secret: false },
    { key: "cancel_url", label: "Cancel shipment URL (optional)", secret: false },
    { key: "auth_header", label: "Auth header value (e.g. Bearer abc)", secret: true },
    { key: "webhook_secret", label: "Webhook secret", secret: true },
    { key: "request_mapping", label: "Request mapping (JSON, optional)", secret: false },
  ],
};

/** Normalised tracking vocabulary emitted by all providers. */
export const TRACK = {
  CREATED: "SHIPMENT_CREATED", PICKED_UP: "PICKED_UP", IN_TRANSIT: "IN_TRANSIT", OUT_FOR_DELIVERY: "OUT_FOR_DELIVERY",
  DELIVERED: "DELIVERED", NDR: "NDR", RTO_INITIATED: "RTO_INITIATED", RTO_DELIVERED: "RTO_DELIVERED", CANCELLED: "CANCELLED",
} as const;
