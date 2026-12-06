import { ShippingProviderType } from "@nutropact/database";
import type { ShippingSettingsService } from "../shipping-settings.service";
import { classifyStatus, header, hmacHex, httpRequest, pick, safeEq, toDate } from "./provider-http";
import { CourierRate, CreateShipmentParams, IShippingProvider, ProviderError, ShipmentResult, TrackingUpdate, WebhookAuthError } from "./shipping-provider.interface";

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Generic HTTP courier. Defaults to our own JSON shapes; `request_mapping` (JSON in Settings) can remap response fields:
 *   { "rates": { "path": "data.rates", "fields": { "courierName": "name", "courierCode": "id", "estimatedDays": "etd", "rate": "price", "codAvailable": "cod", "codCharges": "cod_fee" } },
 *     "shipment": { "path": "data", "fields": { "awb": "awb_number", "providerShipmentId": "id", "courierName": "courier", "courierCode": "courier_code", "labelUrl": "label", "eta": "eta" } },
 *     "tracking": { "path": "events", "fields": { "awb": "awb", "status": "status", "location": "location", "description": "remark", "timestamp": "time", "ndrReason": "ndr_reason" } } }
 */
export class CustomProvider implements IShippingProvider {
  readonly type = ShippingProviderType.CUSTOM;
  constructor(private readonly id: string, private readonly settings: ShippingSettingsService) {}

  private async ctx() {
    const c = await this.settings.credentials(this.id);
    let mapping: any = {};
    if (c.request_mapping) { try { mapping = JSON.parse(c.request_mapping); } catch { throw new ProviderError("request_mapping is not valid JSON"); } }
    return { c, mapping, headers: c.auth_header ? { Authorization: c.auth_header } : ({} as Record<string, string>) };
  }
  private url(v: string | undefined, name: string) { if (!v) throw new ProviderError(`${name} is not configured`); return v; }

  async isConfigured() { const c = await this.settings.credentials(this.id); return !!c.serviceability_url && !!c.create_shipment_url; }

  async testConnection() {
    try {
      const { c, headers } = await this.ctx();
      await httpRequest("POST", this.url(c.serviceability_url, "serviceability_url"), { headers, json: { pickupPincode: "110001", deliveryPincode: "400001", weightGrams: 500, codAmount: 0 } });
      return { ok: true, message: "Serviceability endpoint responded" };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  }

  async getWalletBalance(): Promise<number | null> { return null; } // custom couriers have no wallet concept

  async checkServiceability(p: { pickupPincode: string; deliveryPincode: string; weightGrams: number; codAmount?: number }): Promise<CourierRate[]> {
    const { c, mapping, headers } = await this.ctx();
    const { data } = await httpRequest("POST", this.url(c.serviceability_url, "serviceability_url"), { headers, json: { pickupPincode: p.pickupPincode, deliveryPincode: p.deliveryPincode, weightGrams: p.weightGrams, codAmount: p.codAmount ?? 0 } });
    const m = mapping.rates ?? {};
    const f = { courierName: "courierName", courierCode: "courierCode", estimatedDays: "estimatedDays", rate: "rate", codAvailable: "codAvailable", codCharges: "codCharges", ...(m.fields ?? {}) };
    const list = pick(data, m.path ?? (Array.isArray(data) ? undefined : "couriers")) ?? [];
    if (!Array.isArray(list)) return [];
    return list.map((r: any) => ({
      courierName: String(pick(r, f.courierName) ?? "Custom courier"), courierCode: String(pick(r, f.courierCode) ?? "CUSTOM"), estimatedDays: Number(pick(r, f.estimatedDays)) || 7,
      rate: Number(pick(r, f.rate)) || 0, codAvailable: pick(r, f.codAvailable) === true || pick(r, f.codAvailable) === 1 || pick(r, f.codAvailable) === "Y", codCharges: Number(pick(r, f.codCharges)) || 0,
    }));
  }

  async createShipment(p: CreateShipmentParams): Promise<ShipmentResult> {
    const { c, mapping, headers } = await this.ctx();
    const { data } = await httpRequest("POST", this.url(c.create_shipment_url, "create_shipment_url"), { headers, json: p });
    const m = mapping.shipment ?? {};
    const f = { awb: "awb", providerShipmentId: "providerShipmentId", courierName: "courierName", courierCode: "courierCode", labelUrl: "labelUrl", eta: "estimatedDeliveryDate", ...(m.fields ?? {}) };
    const d = pick(data, m.path);
    const awb = pick(d, f.awb);
    if (!awb) throw new ProviderError(`Custom courier returned no AWB: ${JSON.stringify(data).slice(0, 200)}`);
    return {
      awb: String(awb), providerShipmentId: String(pick(d, f.providerShipmentId) ?? awb), courierName: String(pick(d, f.courierName) ?? "Custom courier"), courierCode: String(pick(d, f.courierCode) ?? p.courierCode),
      labelUrl: String(pick(d, f.labelUrl) ?? ""), estimatedDeliveryDate: toDate(pick(d, f.eta), new Date(Date.now() + 5 * 86_400_000)), providerResponse: data,
    };
  }

  async cancelShipment(awb: string) {
    const { c, headers } = await this.ctx();
    if (!c.cancel_url) return; // TODO: no cancel endpoint configured — staff cancel with the courier manually
    await httpRequest("POST", c.cancel_url, { headers, json: { awb } });
  }

  async requestReattempt(): Promise<void> { throw new ProviderError("Re-attempt is not supported for custom couriers — arrange it with the courier directly"); }

  async getTracking(awb: string): Promise<TrackingUpdate[]> {
    const { c, mapping, headers } = await this.ctx();
    const base = this.url(c.tracking_url, "tracking_url");
    const url = base.includes("{awb}") ? base.replace("{awb}", encodeURIComponent(awb)) : `${base}${base.includes("?") ? "&" : "?"}awb=${encodeURIComponent(awb)}`;
    const { data } = await httpRequest("GET", url, { headers });
    const m = mapping.tracking ?? {};
    const f = { status: "status", location: "location", description: "description", timestamp: "timestamp", ndrReason: "ndrReason", ...(m.fields ?? {}) };
    const list = pick(data, m.path ?? (Array.isArray(data) ? undefined : "events")) ?? [];
    return (Array.isArray(list) ? list : []).map((e: any) => this.event(awb, e, f));
  }

  private event(awb: string, e: any, f: Record<string, string>): TrackingUpdate {
    const raw = String(pick(e, f.status) ?? "");
    const cls = classifyStatus(`${raw} ${pick(e, f.description) ?? ""}`);
    return { awb, status: cls.status, location: pick(e, f.location), description: String(pick(e, f.description) ?? raw).slice(0, 300), timestamp: toDate(pick(e, f.timestamp)), isNdr: cls.isNdr, ndrReason: cls.isNdr ? String(pick(e, f.ndrReason) ?? pick(e, f.description) ?? "Delivery attempt failed") : undefined, isDelivered: cls.isDelivered, isRto: cls.isRto };
  }

  /** Signature: header X-Webhook-Signature = hex HMAC-SHA256 of the raw body with webhook_secret. */
  async parseWebhook(body: any, headers: any, rawBody?: Buffer): Promise<TrackingUpdate | null> {
    const { c, mapping } = await this.ctx();
    if (!c.webhook_secret) throw new WebhookAuthError("webhook secret not configured");
    const sig = header(headers, "x-webhook-signature");
    if (!sig || !rawBody || !safeEq(hmacHex(c.webhook_secret, rawBody), sig)) throw new WebhookAuthError("bad signature");
    const m = mapping.tracking ?? {};
    const f = { awb: "awb", status: "status", location: "location", description: "description", timestamp: "timestamp", ndrReason: "ndrReason", ...(m.fields ?? {}) };
    const awb = pick(body, f.awb);
    if (!awb || !pick(body, f.status)) return null;
    return this.event(String(awb), body, f);
  }
}
