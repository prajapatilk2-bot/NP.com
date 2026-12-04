import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform } from "@nutropact/database";
import { IntegrationEventQueueService } from "../event-queue/integration-event-queue.service";
import { HashedAudienceService } from "../hashed-audience.service";
import { IntegrationConfigService } from "../integration-config.service";
import { GOOGLE_ADS_API_VERSION } from "../integrations.constants";
import type { DomainEvent, SyncOutcome, TestResult } from "../integrations.types";
import { hashPhone, hashPii, IntegrationHttpError, postJson, scrub } from "../integrations.util";

export interface GA4Payload { kind: "ga4"; client_id: string; timestamp_micros: number; events: { name: string; params: Record<string, unknown> }[] }
export interface AdsConversionPayload { kind: "ads_conversion"; orderId: string; adjustmentDateTime: string; userIdentifiers: { hashedEmail?: string; hashedPhoneNumber?: string }[] }

const MP = "https://www.google-analytics.com/mp/collect";
const MP_DEBUG = "https://www.google-analytics.com/debug/mp/collect";
const ADS = `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}`;
const CM_BATCH = 1000;
const GA4_NAMES: Record<DomainEvent["type"], string> = { PAGE_VIEW: "page_view", PRODUCT_VIEW: "view_item", ADD_TO_CART: "add_to_cart", PURCHASE: "purchase", CHECKOUT_STARTED: "begin_checkout", SEARCH: "search" };
const adsDate = (d: Date) => `${d.toISOString().slice(0, 19).replace("T", " ")}+00:00`;

@Injectable()
export class GoogleService {
  private readonly logger = new Logger(GoogleService.name);
  private oauth: { token: string; expiresAt: number } | null = null;

  constructor(private readonly config: IntegrationConfigService, private readonly queue: IntegrationEventQueueService, private readonly audiences: HashedAudienceService) {}

  // ── GA4 Measurement Protocol ──

  buildGA4(ev: DomainEvent): GA4Payload | null {
    const clientId = ev.anonymousId ?? (ev.orderId ? `order.${ev.orderId}` : undefined);
    if (!clientId) return null;
    const items = ev.items?.map((i) => ({ item_id: i.productId, ...(i.name ? { item_name: i.name } : {}), price: i.price, quantity: i.quantity }))
      ?? (ev.productId ? [{ item_id: ev.productId, ...(ev.productName ? { item_name: ev.productName } : {}), ...(ev.price != null ? { price: ev.price } : {}), quantity: ev.quantity ?? 1 }] : undefined);
    const params: Record<string, unknown> = {};
    switch (ev.type) {
      case "PAGE_VIEW": params.page_location = ev.sourceUrl; break;
      case "SEARCH": if (!ev.searchTerm) return null; params.search_term = ev.searchTerm; break;
      case "PURCHASE": Object.assign(params, { transaction_id: ev.orderId, value: ev.value, currency: ev.currency, shipping: ev.shipping, tax: ev.tax, items }); break;
      default: Object.assign(params, { currency: ev.currency, ...(ev.value != null ? { value: ev.value } : {}), items });
    }
    return { kind: "ga4", client_id: clientId, timestamp_micros: ev.occurredAt.getTime() * 1000, events: [{ name: GA4_NAMES[ev.type], params: JSON.parse(JSON.stringify(params)) as Record<string, unknown> }] };
  }

  /** Queues a GA4 event. Skips silently when GA4 is not configured. Never throws. */
  async sendGA4Event(ev: DomainEvent): Promise<void> {
    try {
      if (!(await this.config.isConfigured(AdPlatform.GOOGLE))) return;
      const p = this.buildGA4(ev);
      if (p) await this.queue.enqueue(AdPlatform.GOOGLE, p.events[0]?.name ?? "event", ev.eventId, p);
    } catch (e) { this.logger.warn(`ga4 sendGA4Event: ${(e as Error).message}`); }
  }

  /**
   * Google Ads enhanced conversion for a purchase: hashed email/phone attached to the order id the browser tag reported
   * (transaction_id). Skips silently unless Google Ads is fully configured and the order has contact details. Never throws.
   */
  async sendAdConversion(ev: DomainEvent): Promise<void> {
    try {
      if (ev.type !== "PURCHASE" || !ev.orderId) return;
      const v = await this.config.all();
      if (!(await this.config.googleAdsReady()) || !v["integration.google_ads_conversion_action_id"]) return;
      const ids = [{ hashedEmail: hashPii(ev.user.email) }, { hashedPhoneNumber: hashPhone(ev.user.phone, true) }].filter((i) => Object.values(i)[0]);
      if (!ids.length) return;
      const payload: AdsConversionPayload = { kind: "ads_conversion", orderId: ev.orderId, adjustmentDateTime: adsDate(ev.occurredAt), userIdentifiers: ids as AdsConversionPayload["userIdentifiers"] };
      await this.queue.enqueue(AdPlatform.GOOGLE, "ads_conversion", ev.eventId, payload);
    } catch (e) { this.logger.warn(`google sendAdConversion: ${(e as Error).message}`); }
  }

  async deliver(payload: unknown): Promise<unknown> {
    const p = payload as GA4Payload | AdsConversionPayload;
    if (p.kind === "ads_conversion") return this.uploadAdjustment(p);
    const v = await this.config.all();
    const id = v["integration.google_measurement_id"], secret = v["integration.google_api_secret"];
    if (!id || !secret) throw new Error("Not configured");
    const { kind: _k, ...body } = p; // eslint-disable-line @typescript-eslint/no-unused-vars
    return (await postJson(`${MP}?measurement_id=${encodeURIComponent(id)}&api_secret=${encodeURIComponent(secret)}`, body)).json;
  }

  /** Admin test: GA4's debug endpoint validates the hit and returns validation messages (nothing is recorded). */
  async sendTest(): Promise<TestResult> {
    if (!(await this.config.isConfigured(AdPlatform.GOOGLE, true))) return { success: false, error: "Not configured" };
    try {
      const v = await this.config.all();
      const r = await postJson(`${MP_DEBUG}?measurement_id=${encodeURIComponent(v["integration.google_measurement_id"])}&api_secret=${encodeURIComponent(v["integration.google_api_secret"])}`,
        { client_id: "admin-test", events: [{ name: "page_view", params: { page_location: "https://example.com/test" } }] });
      const msgs = ((r.json as { validationMessages?: unknown[] } | null)?.validationMessages ?? []);
      return { success: msgs.length === 0, response: r.json, ...(msgs.length ? { error: "GA4 reported validation problems" } : {}) };
    } catch (e) { return { success: false, error: scrub((e as Error).message) }; }
  }

  // ── Google Ads (OAuth refresh-token flow) ──

  private async accessToken(): Promise<string> {
    if (this.oauth && this.oauth.expiresAt > Date.now() + 60_000) return this.oauth.token;
    const v = await this.config.all();
    let res: Response;
    try {
      res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(10_000),
        body: new URLSearchParams({ client_id: v["integration.google_ads_client_id"], client_secret: v["integration.google_ads_client_secret"], refresh_token: v["integration.google_ads_refresh_token"], grant_type: "refresh_token" }),
      });
    } catch (e) { throw new IntegrationHttpError(0, scrub(`oauth network error: ${(e as Error).message}`)); }
    const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
    if (!res.ok || !json.access_token) throw new IntegrationHttpError(res.status, scrub(`Google OAuth refused the refresh token: ${json.error ?? res.status}`));
    this.oauth = { token: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
    return json.access_token;
  }

  private async adsHeaders(): Promise<Record<string, string>> {
    const v = await this.config.all();
    return { Authorization: `Bearer ${await this.accessToken()}`, "developer-token": v["integration.google_ads_developer_token"] };
  }
  private customerId = async () => (await this.config.all())["integration.google_ads_customer_id"].replace(/\D/g, "");

  private async uploadAdjustment(p: AdsConversionPayload): Promise<unknown> {
    const v = await this.config.all();
    if (!(await this.config.googleAdsReady()) || !v["integration.google_ads_conversion_action_id"]) throw new Error("Not configured");
    const cid = await this.customerId();
    const r = await postJson(`${ADS}/customers/${cid}:uploadConversionAdjustments`, {
      conversionAdjustments: [{ conversionAction: `customers/${cid}/conversionActions/${v["integration.google_ads_conversion_action_id"].replace(/\D/g, "")}`, adjustmentType: "ENHANCEMENT", orderId: p.orderId, adjustmentDateTime: p.adjustmentDateTime, userIdentifiers: p.userIdentifiers }],
      partialFailure: true,
    }, await this.adsHeaders());
    const partial = (r.json as { partialFailureError?: { message?: string } } | null)?.partialFailureError;
    if (partial) throw new Error(scrub(`Google Ads rejected the adjustment: ${partial.message ?? "partial failure"}`));
    return r.json;
  }

  /** Customer Match: user list (created once) → offline job → hashed identifiers → run. Never throws. */
  async syncCustomerMatch(segmentId: string): Promise<SyncOutcome> {
    try {
      if (!(await this.config.googleAdsReady())) {
        this.logger.warn("Google Customer Match sync skipped — not configured");
        return { status: "skipped", memberCount: 0, message: "Google audience sync skipped — not configured (customer ID, developer token and OAuth credentials are required)" };
      }
      const data = await this.audiences.forSegment(segmentId);
      if (!data) return { status: "failed", memberCount: 0, message: "Segment not found" };
      if (!data.members.length) return { status: "skipped", memberCount: 0, message: "No members with marketing consent to sync" };

      const cid = await this.customerId();
      const headers = await this.adsHeaders();
      let list = await this.audiences.externalId("google", segmentId);
      if (!list) {
        const r = await postJson(`${ADS}/customers/${cid}/userLists:mutate`, {
          operations: [{ create: { name: `NutroPact — ${data.segment.name} (${segmentId.slice(-6)})`.slice(0, 120), description: "Synced from NutroPact (hashed, consented customers)", membershipLifeSpan: 10000, crmBasedUserList: { uploadKeyType: "CONTACT_INFO", dataSourceType: "FIRST_PARTY" } } }],
        }, headers);
        list = (r.json as { results?: { resourceName?: string }[] } | null)?.results?.[0]?.resourceName ?? null;
        if (!list) throw new Error("Google Ads did not return a user list");
        await this.audiences.saveExternalId("google", segmentId, list);
      }
      const job = await postJson(`${ADS}/customers/${cid}/offlineUserDataJobs:create`, {
        job: { type: "CUSTOMER_MATCH_USER_LIST", customerMatchUserListMetadata: { userList: list, consent: { adUserData: "GRANTED", adPersonalization: "GRANTED" } } },
      }, headers);
      const jobName = (job.json as { resourceName?: string } | null)?.resourceName;
      if (!jobName) throw new Error("Google Ads did not return an upload job");
      for (let i = 0; i < data.members.length; i += CM_BATCH) {
        const ops = data.members.slice(i, i + CM_BATCH).map((m) => ({ create: { userIdentifiers: [{ hashedEmail: m.emailHash }, ...(m.phoneE164Hash ? [{ hashedPhoneNumber: m.phoneE164Hash }] : [])] } }));
        await postJson(`${ADS}/${jobName}:addOperations`, { operations: ops, enablePartialFailure: true }, headers);
      }
      await postJson(`${ADS}/${jobName}:run`, {}, headers); // Google processes the job asynchronously (match rate shows up in Google Ads)
      return { status: "success", memberCount: data.members.length };
    } catch (e) {
      return { status: "failed", memberCount: 0, message: scrub((e as Error).message) };
    }
  }
}
