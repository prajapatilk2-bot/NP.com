import { apiFetch, qs, type Paginated } from "./client";

export type IntegrationPlatform = "meta" | "google" | "tiktok" | "pinterest";
export type EventStatus = "PENDING" | "SENT" | "FAILED" | "RETRYING" | "DEAD";
export const EVENT_STATUSES: EventStatus[] = ["PENDING", "SENT", "FAILED", "RETRYING", "DEAD"];
export const PLATFORM_ENUMS = ["META", "GOOGLE", "TIKTOK", "PINTEREST"] as const;

export interface PlatformStatus { configured: boolean; eventsSentToday: number; failedToday: number; dead: number }
export type IntegrationStatus = Record<IntegrationPlatform, PlatformStatus> & { deadTotal: number };
export interface TestResult { success: boolean; response?: unknown; error?: string }
export interface IntegrationEvent {
  id: string; platform: "META" | "GOOGLE" | "TIKTOK" | "PINTEREST"; eventName: string; eventId: string; payload: unknown; status: EventStatus;
  errorMessage: string | null; attempts: number; sentAt: string | null; createdAt: string; updatedAt: string;
}

export const getIntegrationStatus = () => apiFetch<IntegrationStatus>("/admin/integrations/status");
export const testIntegration = (p: IntegrationPlatform) => apiFetch<TestResult>(`/admin/integrations/${p}/test`, { method: "POST" });
export const listIntegrationEvents = (q: { page?: number; limit?: number; platform?: string; status?: string; dateFrom?: string; dateTo?: string } = {}) => apiFetch<Paginated<IntegrationEvent>>(`/admin/integrations/events${qs({ ...q })}`);
export const retryIntegrationEvent = (id: string) => apiFetch<IntegrationEvent>(`/admin/integrations/events/${id}/retry`, { method: "POST" });

export interface FieldDef { key: string; label: string; secret?: boolean; hint?: string }
export interface PlatformDef { id: IntegrationPlatform; name: string; blurb: string; sections: { title: string; fields: FieldDef[] }[]; testNote?: string }
export const PLATFORMS: PlatformDef[] = [
  {
    id: "meta", name: "Meta", blurb: "Pixel + Conversions API, Custom Audiences",
    testNote: "Sends a PageView through the Conversions API. Set a Test Event Code to see it under Events Manager → Test Events; without one it counts as a real PageView.",
    sections: [{ title: "Meta credentials", fields: [
      { key: "integration.meta_pixel_id", label: "Meta Pixel ID", hint: "Public. The browser pixel itself loads from NEXT_PUBLIC_META_PIXEL_ID at build time." },
      { key: "integration.meta_access_token", label: "Access Token (Conversions API / Marketing API)", secret: true },
      { key: "integration.meta_dataset_id", label: "Dataset ID", hint: "Defaults to the Pixel ID when empty." },
      { key: "integration.meta_ad_account_id", label: "Ad Account ID (Custom Audiences)", hint: "Digits, with or without the act_ prefix." },
      { key: "integration.meta_test_event_code", label: "Test Event Code", hint: "Remove it once testing is done." },
    ] }],
  },
  {
    id: "google", name: "Google", blurb: "GA4, Google Ads conversions, Customer Match",
    testNote: "Validates a page_view hit against GA4's debug endpoint — nothing is recorded in your reports.",
    sections: [
      { title: "Google Analytics 4", fields: [
        { key: "integration.google_measurement_id", label: "GA4 Measurement ID", hint: "Public, e.g. G-XXXXXXXXXX" },
        { key: "integration.google_api_secret", label: "GA4 API Secret", secret: true },
      ] },
      { title: "Google Ads conversions", fields: [
        { key: "integration.google_ads_conversion_id", label: "Google Ads Conversion ID", hint: "Public, e.g. AW-123456789" },
        { key: "integration.google_ads_conversion_label", label: "Google Ads Conversion Label" },
        { key: "integration.google_ads_conversion_action_id", label: "Conversion Action ID", hint: "Numeric id of the conversion action (used for server-side enhanced conversions)." },
      ] },
      { title: "Google Ads API (Customer Match + enhanced conversions)", fields: [
        { key: "integration.google_ads_customer_id", label: "Google Ads Customer ID" },
        { key: "integration.google_ads_developer_token", label: "Developer Token", secret: true },
        { key: "integration.google_ads_client_id", label: "OAuth Client ID" },
        { key: "integration.google_ads_client_secret", label: "OAuth Client Secret", secret: true },
        { key: "integration.google_ads_refresh_token", label: "OAuth Refresh Token", secret: true },
      ] },
    ],
  },
  {
    id: "tiktok", name: "TikTok", blurb: "Pixel + Events API",
    testNote: "Sends a ViewContent event through the Events API.",
    sections: [{ title: "TikTok credentials", fields: [
      { key: "integration.tiktok_pixel_id", label: "Pixel ID", hint: "Public. The browser pixel loads from NEXT_PUBLIC_TIKTOK_PIXEL_ID at build time." },
      { key: "integration.tiktok_access_token", label: "Events API Access Token", secret: true },
      { key: "integration.tiktok_advertiser_id", label: "Advertiser ID", hint: "Needed to sync ad spend for the ROAS report. Public identifier." },
    ] }],
  },
  {
    id: "pinterest", name: "Pinterest", blurb: "Pinterest Tag + Conversions API, catalog feed",
    testNote: "Sends a test page_visit through the Conversions API (test mode — not counted). The catalog feed is served at /api/v1/feeds/pinterest-catalog.json.",
    sections: [{ title: "Pinterest credentials", fields: [
      { key: "integration.pinterest_pixel_id", label: "Pinterest Tag ID", hint: "Public. The browser tag loads from NEXT_PUBLIC_PINTEREST_PIXEL_ID at build time." },
      { key: "integration.pinterest_access_token", label: "Conversions API Access Token (OAuth)", secret: true },
      { key: "integration.pinterest_ad_account_id", label: "Ad Account ID" },
      { key: "integration.pinterest_app_secret", label: "App Secret", secret: true },
    ] }],
  },
];
export const platformDef = (id: string) => PLATFORMS.find((p) => p.id === id);
