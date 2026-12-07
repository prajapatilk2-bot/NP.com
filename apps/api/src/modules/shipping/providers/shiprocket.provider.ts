import { Logger } from "@nestjs/common";
import { ShippingProviderType } from "@nutropact/database";
import type { ShippingSettingsService } from "../shipping-settings.service";
import { classifyStatus, header, hmacHex, httpRequest, safeEq, toDate } from "./provider-http";
import { CourierRate, CreateShipmentParams, IShippingProvider, ProviderError, ShipmentResult, TrackingUpdate, WebhookAuthError } from "./shipping-provider.interface";

const BASE = "https://apiv2.shiprocket.in/v1/external";
const tokens = new Map<string, { token: string; at: number }>(); // JWT per provider id (Shiprocket tokens last 10 days; we refresh daily)

/* eslint-disable @typescript-eslint/no-explicit-any */
export class ShiprocketProvider implements IShippingProvider {
  readonly type = ShippingProviderType.SHIPROCKET;
  private readonly logger = new Logger("ShiprocketProvider");
  constructor(private readonly id: string, private readonly settings: ShippingSettingsService) {}

  private creds() { return this.settings.credentials(this.id); }

  async isConfigured() { const c = await this.creds(); return !!c.email && !!c.password; }

  private async login(force = false): Promise<string> {
    const cached = tokens.get(this.id);
    if (!force && cached && Date.now() - cached.at < 24 * 3_600_000) return cached.token;
    const c = await this.creds();
    if (!c.email || !c.password) throw new ProviderError("Shiprocket credentials are not configured");
    const { data } = await httpRequest("POST", `${BASE}/auth/login`, { json: { email: c.email, password: c.password } });
    if (!data?.token) throw new ProviderError("Shiprocket login did not return a token");
    tokens.set(this.id, { token: data.token, at: Date.now() });
    return data.token;
  }

  /** Authenticated call; re-logs in once on 401. */
  private async call(method: string, path: string, json?: unknown): Promise<any> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.login(attempt > 0);
      try { return (await httpRequest(method, `${BASE}${path}`, { headers: { Authorization: `Bearer ${token}` }, json })).data; }
      catch (e) { if (e instanceof ProviderError && e.status === 401 && attempt === 0) continue; throw e; }
    }
    throw new ProviderError("unreachable");
  }

  async testConnection() {
    try { await this.login(true); return { ok: true, message: "Connected to Shiprocket" }; }
    catch (e) {
      // Trim embedded JSON bodies (e.g. "HTTP 403: {...}") to keep the message safe for
      // embedding in JSON without nested-quote issues in test parsers and log consumers.
      const raw = (e as Error).message;
      const msg = raw.replace(/^(HTTP \d+):.*/, "$1: Authentication failed").slice(0, 200);
      return { ok: false, message: msg };
    }
  }

  async getWalletBalance(): Promise<number | null> {
    const d = await this.call("GET", "/account/details/wallet-balance");
    const n = Number(d?.data?.balance_amount ?? d?.balance_amount);
    return Number.isFinite(n) ? n : null;
  }

  // NOTE: Shiprocket's documented serviceability call is a GET with query params (the spec said POST).
  async checkServiceability(p: { pickupPincode: string; deliveryPincode: string; weightGrams: number; codAmount?: number }): Promise<CourierRate[]> {
    const cod = (p.codAmount ?? 0) > 0;
    const q = new URLSearchParams({ pickup_postcode: p.pickupPincode, delivery_postcode: p.deliveryPincode, weight: String(Math.max(0.1, p.weightGrams / 1000)), cod: cod ? "1" : "0" });
    const d = await this.call("GET", `/courier/serviceability/?${q}`);
    const list: any[] = d?.data?.available_courier_companies ?? [];
    return list
      .filter((c) => c.is_active !== 0 && c.is_active !== false && (!cod || Number(c.cod) === 1 || c.cod === true))
      .map((c) => ({
        courierName: String(c.courier_name), courierCode: String(c.courier_company_id),
        estimatedDays: Number(c.estimated_delivery_days) || 7, rate: Number(c.rate) || 0,
        codAvailable: Number(c.cod) === 1 || c.cod === true, codCharges: Number(c.cod_charges) || 0,
      }));
  }

  async createShipment(p: CreateShipmentParams): Promise<ShipmentResult> {
    const c = await this.creds();
    const [first, ...rest] = p.customerName.trim().split(/\s+/);
    const orderBody = {
      order_id: p.orderNumber, order_date: new Date().toISOString().slice(0, 16).replace("T", " "),
      pickup_location: c.pickup_location || "Primary", channel_id: c.channel_id || "",
      billing_customer_name: first || "Customer", billing_last_name: rest.join(" "), billing_address: p.deliveryAddress.line1, billing_address_2: p.deliveryAddress.line2 ?? "",
      billing_city: p.deliveryAddress.city, billing_pincode: p.deliveryAddress.pincode, billing_state: p.deliveryAddress.state, billing_country: "India",
      billing_email: p.customerEmail, billing_phone: p.customerPhone.replace(/\D/g, "").slice(-10), shipping_is_billing: true,
      order_items: p.items.map((i) => ({ name: i.name, sku: i.sku, units: i.quantity, selling_price: i.unitPrice })),
      payment_method: p.codAmount > 0 ? "COD" : "Prepaid", sub_total: p.codAmount > 0 ? p.codAmount : p.declaredValue,
      length: p.lengthCm, breadth: p.widthCm, height: p.heightCm, weight: Math.max(0.1, p.totalWeightGrams / 1000),
    };
    const order = await this.call("POST", "/orders/create/adhoc", orderBody);
    const shipmentId = order?.shipment_id, srOrderId = order?.order_id;
    if (!shipmentId) throw new ProviderError(`Shiprocket did not create the order: ${JSON.stringify(order).slice(0, 200)}`);
    const awbRes = await this.call("POST", "/courier/assign/awb", { shipment_id: shipmentId, courier_id: p.courierCode });
    const awb = awbRes?.response?.data?.awb_code;
    if (!awb) throw new ProviderError(`Shiprocket did not assign an AWB: ${JSON.stringify(awbRes).slice(0, 200)}`);
    let labelUrl = "";
    try { const l = await this.call("POST", "/courier/generate/label", { shipment_id: [shipmentId] }); labelUrl = l?.label_url ?? ""; }
    catch (e) { this.logger.warn(`label generation failed: ${(e as Error).message}`); } // the shipment exists; staff can fetch the label later
    const etd = awbRes?.response?.data?.etd ?? undefined;
    return {
      providerShipmentId: String(shipmentId), awb: String(awb), courierName: String(awbRes.response.data.courier_name ?? p.courierCode), courierCode: p.courierCode,
      labelUrl, estimatedDeliveryDate: toDate(etd, new Date(Date.now() + 5 * 86_400_000)), providerResponse: { orderId: srOrderId, shipmentId, assign: awbRes?.response?.data },
    };
  }

  async cancelShipment(awb: string) { await this.call("POST", "/orders/cancel", { awbs: [awb] }); }

  async getTracking(awb: string): Promise<TrackingUpdate[]> {
    const d = await this.call("GET", `/courier/track/awb/${encodeURIComponent(awb)}`);
    const acts: any[] = d?.tracking_data?.shipment_track_activities ?? [];
    return acts.map((a) => {
      const text = `${a["sr-status-label"] ?? ""} ${a.activity ?? ""} ${a.status ?? ""}`.trim();
      const cls = classifyStatus(text);
      return { awb, status: cls.status, location: a.location, description: String(a.activity ?? a["sr-status-label"] ?? a.status ?? "").slice(0, 300), timestamp: toDate(a.date), isNdr: cls.isNdr, ndrReason: cls.isNdr ? String(a.activity ?? a.status ?? "Delivery attempt failed") : undefined, isDelivered: cls.isDelivered, isRto: cls.isRto };
    });
  }

  async requestReattempt(awb: string) { await this.call("POST", `/ndr/${encodeURIComponent(awb)}/action`, { action: "re-attempt", comments: "Customer requested re-attempt" }); }

  async parseWebhook(body: any, headers: any, rawBody?: Buffer): Promise<TrackingUpdate | null> {
    const secret = (await this.creds()).webhook_secret;
    if (!secret) throw new WebhookAuthError("webhook secret not configured"); // unauthenticated webhooks are never trusted
    const sig = header(headers, "x-shiprocket-hmac-sha256");
    const token = header(headers, "x-api-key"); // Shiprocket's native method sends the configured token here
    const okHmac = !!sig && !!rawBody && safeEq(hmacHex(secret, rawBody), sig);
    if (!okHmac && !(token && safeEq(token, secret))) throw new WebhookAuthError("bad signature");
    const awb = body?.awb ?? body?.awb_code;
    const label = body?.current_status ?? body?.shipment_status;
    if (!awb || !label) return null;
    const cls = classifyStatus(`${label} ${body?.scans?.[0]?.activity ?? ""}`);
    return { awb: String(awb), status: cls.status, location: body?.scans?.[0]?.location, description: String(label), timestamp: toDate(body?.current_timestamp), isNdr: cls.isNdr, ndrReason: cls.isNdr ? String(body?.scans?.[0]?.activity ?? label) : undefined, isDelivered: cls.isDelivered, isRto: cls.isRto };
  }
}
