import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "@nutropact/database";
import { GoogleService } from "./google/google.service";
import { IntegrationConfigService } from "./integration-config.service";
import type { AdContext, DomainEvent, DomainEventType, UserInfo } from "./integrations.types";
import { MetaService } from "./meta/meta.service";
import { PinterestService } from "./pinterest/pinterest.service";
import { TikTokService } from "./tiktok/tiktok.service";

const HANDLED: Record<string, DomainEventType> = { PAGE_VIEW: "PAGE_VIEW", PRODUCT_VIEW: "PRODUCT_VIEW", ADD_TO_CART: "ADD_TO_CART", CHECKOUT_STARTED: "CHECKOUT_STARTED", SEARCH: "SEARCH" };
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
const str = (v: unknown, max = 200): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

export interface VisitorEventInput {
  eventType: string; eventId?: string; anonymousId: string; sessionId: string; pageUrl: string; productId?: string | null; orderId?: string | null;
  properties?: Record<string, unknown>; consentGiven: boolean; customerId?: string | null; ip?: string; userAgent?: string; adCookies?: { fbp?: string; fbc?: string; ttclid?: string } | null;
}

/**
 * Turns first-party events (visitor events, confirmed orders) into platform events and queues them. Everything is fire-and-forget
 * and never throws; nothing is sent for visitors without consent or for platforms that are not configured.
 */
@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);

  constructor(
    private readonly prisma: PrismaClient, private readonly config: ConfigService, private readonly settings: IntegrationConfigService,
    private readonly meta: MetaService, private readonly google: GoogleService, private readonly tiktok: TikTokService, private readonly pinterest: PinterestService,
  ) {}

  private frontend(path: string): string {
    const base = (this.config.get<string[]>("app.frontendUrls") ?? [])[0]?.replace(/\/$/, "") ?? "";
    return `${base}${path.split(/[?#]/)[0]?.slice(0, 500) ?? "/"}`;
  }

  /** Same id the browser pixel uses: `<TYPE>_<orderId|sessionId>_<unix seconds>[_<productId>]`. The client's id wins when it sent one. */
  static eventId(type: string, ref: string, at: Date, productId?: string | null): string {
    return `${type}_${ref}_${Math.floor(at.getTime() / 1000)}${productId ? `_${productId}` : ""}`;
  }

  async dispatch(ev: DomainEvent): Promise<void> {
    await Promise.allSettled([this.meta.sendEvent(ev), this.google.sendGA4Event(ev), this.tiktok.sendEvent(ev), this.pinterest.sendEvent(ev), ev.type === "PURCHASE" ? this.google.sendAdConversion(ev) : Promise.resolve()]);
  }

  /** Called from analytics ingest. Only consented visitors; PURCHASE is deliberately ignored here (sent from the confirmed order). */
  fromVisitorEvent(i: VisitorEventInput): void {
    void this.visitorEvent(i).catch((e: Error) => this.logger.warn(`visitor event not forwarded: ${e.message}`));
  }

  private async visitorEvent(i: VisitorEventInput): Promise<void> {
    const type = HANDLED[i.eventType];
    if (!type || !i.consentGiven || !i.adCookies) return; // needs analytics consent AND the ad-consent marker (X-Ad-Cookies, sent only when ad cookies are allowed)
    if (!(await this.settings.anyConfigured())) return;

    const p = i.properties ?? {};
    const at = new Date();
    const user: UserInfo = {};
    if (i.customerId) {
      const c = await this.prisma.customer.findUnique({ where: { id: i.customerId }, select: { id: true, email: true, phone: true, firstName: true, lastName: true } });
      if (c) Object.assign(user, { email: c.email, phone: c.phone, firstName: c.firstName, lastName: c.lastName, externalId: c.id });
    }
    const price = num(p.price) ?? num(p.unitPrice);
    const quantity = num(p.quantity);
    const value = num(p.value) ?? (price != null ? price * (quantity ?? 1) : num(p.total));
    const ad: AdContext = { ip: i.ip, userAgent: i.userAgent, fbp: i.adCookies?.fbp, fbc: i.adCookies?.fbc, ttclid: i.adCookies?.ttclid };
    await this.dispatch({
      type, eventId: i.eventId ?? IntegrationsService.eventId(type, i.sessionId, at, i.productId), occurredAt: at,
      sourceUrl: this.frontend(i.pageUrl), anonymousId: i.anonymousId, productId: i.productId ?? undefined, productName: str(p.name),
      price, quantity, value, currency: "INR", searchTerm: type === "SEARCH" ? str(p.query) : undefined, user, ad,
    });
  }

  /** After payment is verified / an admin confirms the order. Idempotent (event id is the order number). Never throws. */
  onOrderConfirmedInBackground(orderId: string): void {
    void this.orderConfirmed(orderId).catch((e: Error) => this.logger.warn(`order ${orderId} not forwarded: ${e.message}`));
  }

  private async orderConfirmed(orderId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { items: true, customer: { select: { id: true, email: true, phone: true, firstName: true, lastName: true } } } });
    if (!order) return;
    const md = (order.metadata ?? {}) as { anonymousId?: string; adContext?: AdContext };
    if (!md.adContext) return; // the buyer did not consent to ad tracking when ordering
    if (!(await this.settings.anyConfigured())) return;
    const ship = (order.shippingAddress ?? {}) as Record<string, unknown>;
    const c = order.customer;
    await this.dispatch({
      type: "PURCHASE", eventId: `purchase_${order.orderNumber}`, occurredAt: new Date(), sourceUrl: this.frontend("/checkout/success"), anonymousId: md.anonymousId,
      orderId: order.orderNumber, value: Number(order.totalAmount), currency: order.currency, shipping: Number(order.shippingAmount), tax: Number(order.taxAmount),
      items: order.items.map((i) => ({ productId: i.productId, name: i.name, quantity: i.quantity, price: Number(i.price) })),
      user: {
        email: c?.email ?? order.guestEmail, phone: c?.phone ?? order.guestPhone ?? str(ship.phone), firstName: c?.firstName ?? str(ship.firstName), lastName: c?.lastName ?? str(ship.lastName),
        city: str(ship.city), state: str(ship.state), pincode: str(ship.pincode), externalId: c?.id ?? null,
      },
      ad: md.adContext,
    });
  }
}
