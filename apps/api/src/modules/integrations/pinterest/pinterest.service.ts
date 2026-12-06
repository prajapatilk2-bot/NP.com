import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform } from "@nutropact/database";
import { IntegrationEventQueueService } from "../event-queue/integration-event-queue.service";
import { IntegrationConfigService } from "../integration-config.service";
import type { DomainEvent, TestResult } from "../integrations.types";
import { hashPhone, hashPii, postJson, scrub } from "../integrations.util";

/** One Pinterest Conversions API (v5) event. All PII is SHA-256 hashed before it is built. */
export interface PinterestEvent {
  event_name: string; action_source: "web"; event_time: number; event_id: string; event_source_url?: string;
  user_data: { em?: string[]; ph?: string[]; client_ip_address?: string; client_user_agent?: string };
  custom_data?: Record<string, unknown>;
}

const NAMES: Partial<Record<DomainEvent["type"], string>> = { PAGE_VIEW: "page_visit", PRODUCT_VIEW: "page_visit", ADD_TO_CART: "add_to_cart", PURCHASE: "checkout" };

@Injectable()
export class PinterestService {
  private readonly logger = new Logger(PinterestService.name);
  constructor(private readonly config: IntegrationConfigService, private readonly queue: IntegrationEventQueueService) {}

  build(ev: DomainEvent): PinterestEvent | null {
    const name = NAMES[ev.type];
    if (!name) return null;
    const u = ev.user, em = hashPii(u.email), ph = hashPhone(u.phone, true);
    const user_data: PinterestEvent["user_data"] = {};
    if (em) user_data.em = [em];
    if (ph) user_data.ph = [ph];
    if (ev.ad.ip) user_data.client_ip_address = ev.ad.ip;
    if (ev.ad.userAgent) user_data.client_user_agent = ev.ad.userAgent;
    const ids = ev.items?.map((i) => i.productId) ?? (ev.productId ? [ev.productId] : []);
    const custom: Record<string, unknown> = { currency: ev.currency || "INR" };
    if (ev.value != null) custom.value = String(ev.value);
    if (ids.length) { custom.content_ids = ids; custom.content_type = "product"; }
    if (ev.type === "PURCHASE" && ev.orderId) custom.order_id = ev.orderId;
    return { event_name: name, action_source: "web", event_time: Math.floor(ev.occurredAt.getTime() / 1000), event_id: ev.eventId, event_source_url: ev.sourceUrl || undefined, user_data, custom_data: custom };
  }

  async sendEvent(ev: DomainEvent): Promise<void> {
    try {
      if (!(await this.config.isConfigured(AdPlatform.PINTEREST))) return;
      const event = this.build(ev);
      if (event) await this.queue.enqueue(AdPlatform.PINTEREST, event.event_name, event.event_id, event);
    } catch (e) { this.logger.warn(`pinterest sendEvent: ${(e as Error).message}`); }
  }

  async deliver(payload: unknown, test = false): Promise<unknown> {
    const v = await this.config.all();
    const account = v["integration.pinterest_ad_account_id"], token = v["integration.pinterest_access_token"];
    if (!account || !token) throw new Error("Not configured");
    const url = `https://api.pinterest.com/v5/ad_accounts/${encodeURIComponent(account)}/events${test ? "?test=true" : ""}`;
    const res = await postJson(url, { data: [payload] }, { Authorization: `Bearer ${token}` });
    return res.json;
  }

  async sendTest(): Promise<TestResult> {
    if (!(await this.config.isConfigured(AdPlatform.PINTEREST, true))) return { success: false, error: "Not configured" };
    try {
      const event: PinterestEvent = { event_name: "page_visit", action_source: "web", event_time: Math.floor(Date.now() / 1000), event_id: `test_${Date.now()}`, user_data: { client_user_agent: "NutroPact-admin-test", em: [hashPii("admin-test@example.com") as string] } };
      return { success: true, response: await this.deliver(event, true) };
    } catch (e) { return { success: false, error: scrub((e as Error).message) }; }
  }
}
