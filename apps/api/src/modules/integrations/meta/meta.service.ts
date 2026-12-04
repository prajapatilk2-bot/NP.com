import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform } from "@nutropact/database";
import { IntegrationEventQueueService } from "../event-queue/integration-event-queue.service";
import { HashedAudienceService } from "../hashed-audience.service";
import { IntegrationConfigService } from "../integration-config.service";
import { META_GRAPH_VERSION } from "../integrations.constants";
import type { DomainEvent, SyncOutcome, TestResult } from "../integrations.types";
import { hashPhone, hashPii, postJson, scrub, sha256 } from "../integrations.util";

/** The event exactly as sent to Meta (PII already hashed). Credentials are never part of it. */
export interface MetaCAPIEvent {
  event_name: string; event_time: number; event_id: string; event_source_url?: string; action_source: "website";
  user_data: Record<string, string | undefined>;
  custom_data?: Record<string, unknown>;
}

const NAMES: Partial<Record<DomainEvent["type"], string>> = { PRODUCT_VIEW: "ViewContent", ADD_TO_CART: "AddToCart", CHECKOUT_STARTED: "InitiateCheckout", PURCHASE: "Purchase" };
const GRAPH = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
const UPLOAD_BATCH = 5000;

@Injectable()
export class MetaService {
  private readonly logger = new Logger(MetaService.name);
  constructor(private readonly config: IntegrationConfigService, private readonly queue: IntegrationEventQueueService, private readonly audiences: HashedAudienceService) {}

  /** Maps a domain event to a CAPI event. Product ids and values only — no product names or categories are sent. */
  build(ev: DomainEvent): MetaCAPIEvent | null {
    const name = NAMES[ev.type];
    if (!name) return null;
    const u = ev.user;
    const user_data: MetaCAPIEvent["user_data"] = {
      em: hashPii(u.email), ph: hashPhone(u.phone), fn: hashPii(u.firstName), ln: hashPii(u.lastName), ct: hashPii(u.city), st: hashPii(u.state),
      zp: hashPii(u.pincode?.replace(/\s/g, "")), country: sha256("in"),
      external_id: u.externalId ? sha256(u.externalId) : ev.anonymousId ? sha256(ev.anonymousId) : undefined,
      client_ip_address: ev.ad.ip, client_user_agent: ev.ad.userAgent, // raw by Meta's requirement
      fbc: ev.ad.fbc, fbp: ev.ad.fbp,
    };
    for (const k of Object.keys(user_data)) if (user_data[k] === undefined) delete user_data[k];

    const custom: Record<string, unknown> = { currency: ev.currency };
    const ids = ev.items?.map((i) => i.productId) ?? (ev.productId ? [ev.productId] : []);
    if (ids.length) { custom.content_ids = ids; custom.content_type = "product"; }
    if (ev.value != null) custom.value = ev.value;
    if (ev.type === "PURCHASE") {
      custom.num_items = ev.items?.reduce((n, i) => n + i.quantity, 0) ?? undefined;
      custom.order_id = ev.orderId;
      custom.contents = ev.items?.map((i) => ({ id: i.productId, quantity: i.quantity, item_price: i.price }));
    } else if (ev.type === "ADD_TO_CART" && ev.quantity) custom.contents = [{ id: ev.productId, quantity: ev.quantity, item_price: ev.price }];
    return {
      event_name: name, event_time: Math.floor(ev.occurredAt.getTime() / 1000), event_id: ev.eventId, event_source_url: ev.sourceUrl, action_source: "website",
      user_data, custom_data: JSON.parse(JSON.stringify(custom)) as Record<string, unknown>,
    };
  }

  /** Builds and queues (fire-and-forget). Skips silently when Meta is not configured. Never throws. */
  async sendEvent(ev: DomainEvent): Promise<void> {
    try {
      if (!(await this.config.isConfigured(AdPlatform.META))) return;
      const event = this.build(ev);
      if (event) await this.queue.enqueue(AdPlatform.META, event.event_name, event.event_id, event);
    } catch (e) { this.logger.warn(`meta sendEvent: ${(e as Error).message}`); }
  }

  /** The actual HTTP call (used by the queue worker and the admin test). Throws on failure. */
  async deliver(payload: unknown): Promise<unknown> {
    const v = await this.config.all();
    const token = v["integration.meta_access_token"];
    const dataset = v["integration.meta_dataset_id"] || v["integration.meta_pixel_id"];
    if (!token || !dataset) throw new Error("Not configured");
    const testCode = v["integration.meta_test_event_code"];
    const res = await postJson(`${GRAPH}/${encodeURIComponent(dataset)}/events?access_token=${encodeURIComponent(token)}`, { data: [payload], ...(testCode ? { test_event_code: testCode } : {}) });
    return res.json;
  }

  /** Admin "Send test event": a PageView through CAPI (shows in Events Manager → Test Events when a test code is set). */
  async sendTest(): Promise<TestResult> {
    if (!(await this.config.isConfigured(AdPlatform.META, true))) return { success: false, error: "Not configured" };
    try {
      const event: MetaCAPIEvent = {
        event_name: "PageView", event_time: Math.floor(Date.now() / 1000), event_id: `test_${Date.now()}`, action_source: "website",
        user_data: { client_user_agent: "NutroPact-admin-test", external_id: sha256("admin-test") },
      };
      return { success: true, response: await this.deliver(event) };
    } catch (e) { return { success: false, error: scrub((e as Error).message) }; }
  }

  /** Pushes a segment's hashed members into a Meta Custom Audience (created once, then added to). Never throws. */
  async syncAudience(segmentId: string): Promise<SyncOutcome> {
    try {
      const v = await this.config.all(true);
      const token = v["integration.meta_access_token"];
      const account = v["integration.meta_ad_account_id"].replace(/^act_/, "");
      if (!token || !account) {
        this.logger.warn("Meta audience sync skipped — not configured");
        return { status: "skipped", memberCount: 0, message: "Meta audience sync skipped — not configured (access token and ad account ID are required)" };
      }
      const data = await this.audiences.forSegment(segmentId);
      if (!data) return { status: "failed", memberCount: 0, message: "Segment not found" };
      if (!data.members.length) return { status: "skipped", memberCount: 0, message: "No members with marketing consent to sync" };

      const auth = `access_token=${encodeURIComponent(token)}`;
      let audienceId = await this.audiences.externalId("meta", segmentId);
      if (!audienceId) {
        const r = await postJson(`${GRAPH}/act_${encodeURIComponent(account)}/customaudiences?${auth}`, {
          name: `NutroPact — ${data.segment.name}`.slice(0, 100), subtype: "CUSTOM", description: "Synced from NutroPact (hashed, consented customers)", customer_file_source: "USER_PROVIDED_ONLY",
        });
        audienceId = (r.json as { id?: string } | null)?.id ?? null;
        if (!audienceId) throw new Error("Meta did not return an audience id");
        await this.audiences.saveExternalId("meta", segmentId, audienceId);
      }
      let received = 0;
      for (let i = 0; i < data.members.length; i += UPLOAD_BATCH) {
        const batch = data.members.slice(i, i + UPLOAD_BATCH);
        const r = await postJson(`${GRAPH}/${encodeURIComponent(audienceId)}/users?${auth}`, { payload: { schema: ["EMAIL_SHA256", "PHONE_SHA256"], data: batch.map((m) => [m.emailHash, m.phoneHash ?? ""]) } });
        received += (r.json as { num_received?: number } | null)?.num_received ?? batch.length;
      }
      return { status: "success", memberCount: received };
    } catch (e) {
      return { status: "failed", memberCount: 0, message: scrub((e as Error).message) };
    }
  }
}
