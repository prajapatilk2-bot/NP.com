import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform } from "@nutropact/database";
import { IntegrationEventQueueService } from "../event-queue/integration-event-queue.service";
import { IntegrationConfigService } from "../integration-config.service";
import type { DomainEvent, TestResult } from "../integrations.types";
import { hashPhone, hashPii, postJson, scrub, sha256 } from "../integrations.util";

/** One TikTok Events API (v1.3) event, PII hashed. */
export interface TikTokEvent {
  event: string; event_time: number; event_id: string;
  user: Record<string, string | undefined>;
  page?: { url?: string };
  properties?: Record<string, unknown>;
}

const URL = "https://business-api.tiktok.com/open_api/v1.3/event/track/";
const NAMES: Partial<Record<DomainEvent["type"], string>> = { PAGE_VIEW: "ViewContent", PRODUCT_VIEW: "ViewContent", ADD_TO_CART: "AddToCart", PURCHASE: "CompletePayment" };

@Injectable()
export class TikTokService {
  private readonly logger = new Logger(TikTokService.name);
  constructor(private readonly config: IntegrationConfigService, private readonly queue: IntegrationEventQueueService) {}

  build(ev: DomainEvent): TikTokEvent | null {
    const name = NAMES[ev.type];
    if (!name) return null;
    const u = ev.user;
    const user: TikTokEvent["user"] = {
      email: hashPii(u.email), phone_number: hashPhone(u.phone, true), ttclid: ev.ad.ttclid,
      external_id: u.externalId ? sha256(u.externalId) : ev.anonymousId ? sha256(ev.anonymousId) : undefined,
      ip: ev.ad.ip, user_agent: ev.ad.userAgent,
    };
    for (const k of Object.keys(user)) if (user[k] === undefined) delete user[k];
    const ids = ev.items?.map((i) => i.productId) ?? (ev.productId ? [ev.productId] : []);
    const props: Record<string, unknown> = { currency: ev.currency };
    if (ids.length) { props.content_type = "product"; props.contents = (ev.items ?? [{ productId: ev.productId as string, quantity: ev.quantity ?? 1, price: ev.price ?? 0 }]).map((i) => ({ content_id: i.productId, quantity: i.quantity, price: i.price })); }
    if (ev.value != null) props.value = ev.value;
    if (ev.type === "PURCHASE") props.order_id = ev.orderId;
    return { event: name, event_time: Math.floor(ev.occurredAt.getTime() / 1000), event_id: ev.eventId, user, page: ev.sourceUrl ? { url: ev.sourceUrl } : undefined, properties: JSON.parse(JSON.stringify(props)) as Record<string, unknown> };
  }

  async sendEvent(ev: DomainEvent): Promise<void> {
    try {
      if (!(await this.config.isConfigured(AdPlatform.TIKTOK))) return;
      const event = this.build(ev);
      if (event) await this.queue.enqueue(AdPlatform.TIKTOK, event.event, event.event_id, event);
    } catch (e) { this.logger.warn(`tiktok sendEvent: ${(e as Error).message}`); }
  }

  async deliver(payload: unknown): Promise<unknown> {
    const v = await this.config.all();
    const pixel = v["integration.tiktok_pixel_id"], token = v["integration.tiktok_access_token"];
    if (!pixel || !token) throw new Error("Not configured");
    const res = await postJson(URL, { event_source: "web", event_source_id: pixel, data: [payload] }, { "Access-Token": token });
    const body = res.json as { code?: number; message?: string } | null;
    if (body && typeof body.code === "number" && body.code !== 0) throw new Error(scrub(`TikTok error ${body.code}: ${body.message ?? ""}`)); // TikTok answers HTTP 200 with a non-zero code on failure
    return res.json;
  }

  async sendTest(): Promise<TestResult> {
    if (!(await this.config.isConfigured(AdPlatform.TIKTOK, true))) return { success: false, error: "Not configured" };
    try {
      const event: TikTokEvent = { event: "ViewContent", event_time: Math.floor(Date.now() / 1000), event_id: `test_${Date.now()}`, user: { external_id: sha256("admin-test"), user_agent: "NutroPact-admin-test" } };
      return { success: true, response: await this.deliver(event) };
    } catch (e) { return { success: false, error: scrub((e as Error).message) }; }
  }
}
