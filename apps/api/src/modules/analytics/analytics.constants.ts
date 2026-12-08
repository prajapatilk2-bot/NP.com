export const ANALYTICS_QUEUE = "analytics";
export const ANALYTICS_FAILED_QUEUE = "analytics-failed";
export const ANALYTICS_ATTEMPTS = 3;

export interface AnalyticsJobData {
  anonymousId: string;
  sessionId: string;
  customerId: string | null;
  eventType: string;
  pageUrl: string;
  productId: string | null;
  orderId: string | null;
  properties: Record<string, unknown>;
  consentGiven: boolean;
  ipHash: string | null;
  userAgent: string | null;
  occurredAt: string;
}
export const ROAS_QUEUE = "roas-metrics";
