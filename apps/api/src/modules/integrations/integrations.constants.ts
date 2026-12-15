import { AdPlatform } from "@nutropact/database";

export const INTEGRATION_QUEUE = "integration-events";
export const MAX_ATTEMPTS = 3; // total sends; after the 3rd failure the event is DEAD (admins can retry it by hand)
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000]; // 1 min, 5 min, 15 min (the 3rd delay only applies if MAX_ATTEMPTS is raised)
export const PLATFORMS = [AdPlatform.META, AdPlatform.GOOGLE, AdPlatform.TIKTOK, AdPlatform.PINTEREST] as const;

/** Pinned API versions. TODO: review periodically — Meta and Google retire old versions. */
export const META_GRAPH_VERSION = "v18.0";
export const GOOGLE_ADS_API_VERSION = "v18";

/** Settings keys (table `Settings`). Read with an env-var fallback: integration.meta_pixel_id → INTEGRATION_META_PIXEL_ID. */
export const INTEGRATION_KEYS = [
  "integration.meta_pixel_id", "integration.meta_access_token", "integration.meta_dataset_id", "integration.meta_test_event_code", "integration.meta_ad_account_id",
  "integration.google_measurement_id", "integration.google_api_secret", "integration.google_ads_conversion_id", "integration.google_ads_conversion_label",
  "integration.google_ads_customer_id", "integration.google_ads_developer_token", "integration.google_ads_conversion_action_id",
  "integration.google_ads_client_id", "integration.google_ads_client_secret", "integration.google_ads_refresh_token",
  "integration.tiktok_pixel_id", "integration.tiktok_access_token", "integration.tiktok_advertiser_id",
  "integration.pinterest_pixel_id", "integration.pinterest_access_token", "integration.pinterest_ad_account_id", "integration.pinterest_app_secret",
  "integration.google_places_api_key", "integration.google_place_id",
  "integration.cloudinary_cloud_name", "integration.cloudinary_api_key", "integration.cloudinary_api_secret",
] as const;
export type IntegrationKey = (typeof INTEGRATION_KEYS)[number];

/** Never returned by the settings API (masked) and never written to the audit log. */
export const INTEGRATION_SECRET_KEYS: readonly IntegrationKey[] = [
  "integration.meta_access_token", "integration.google_api_secret", "integration.google_ads_developer_token", "integration.google_ads_client_secret",
  "integration.google_ads_refresh_token", "integration.tiktok_access_token", "integration.pinterest_access_token", "integration.pinterest_app_secret", "integration.google_places_api_key",
  "integration.cloudinary_api_key", "integration.cloudinary_api_secret",
];
