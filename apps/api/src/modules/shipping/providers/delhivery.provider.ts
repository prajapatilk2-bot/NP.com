import { ShippingProviderType } from "@nutropact/database";
import type { ShippingSettingsService } from "../shipping-settings.service";
import { classifyStatus, header, httpRequest, safeEq, toDate } from "./provider-http";
import { CourierRate, CreateShipmentParams, IShippingProvider, ProviderError, ShipmentResult, TrackingUpdate, WebhookAuthError } from "./shipping-provider.interface";

/* eslint-disable @typescript-eslint/no-explicit-any */
export class DelhiveryProvider implements IShippingProvider {
  readonly type = ShippingProviderType.DELHIVERY;
  constructor(private readonly id: string, private readonly settings: ShippingSettingsService) {}

  private async ctx() {
    const c = await this.settings.credentials(this.id);
    if (!c.api_key || !c.base_url) throw new ProviderError("Delhivery credentials are not configured");
    return { c, base: c.base_url.replace(/\/+$/, ""), headers: { Authorization: `Token ${c.api_key}` } };
  }

  async isConfigured() { const c = await this.settings.credentials(this.id); return !!c.api_key && !!c.base_url; }

  async testConnection() {
    try {
      const { base, headers } = await this.ctx();
      await httpRequest("GET", `${base}/c/api/pin-codes/json/?filter_codes=110001`, { headers });
      return { ok: true, message: "Connected to Delhivery" };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  }

  // TODO: Delhivery exposes no public wallet-balance API; the wallet check is skipped for this provider.
  async getWalletBalance(): Promise<number | null> { return null; }

  // The spec's cod_serviceability URL is not a stable public endpoint; pincode serviceability + the invoice-charges API are used instead.
  async checkServiceability(p: { pickupPincode: string; deliveryPincode: string; weightGrams: number; codAmount?: number }): Promise<CourierRate[]> {
    const { base, headers } = await this.ctx();
    const pin = await httpRequest("GET", `${base}/c/api/pin-codes/json/?filter_codes=${encodeURIComponent(p.deliveryPincode)}`, { headers });
    const entry = pin.data?.delivery_codes?.[0]?.postal_code;
    if (!entry) return [];
    const cod = (p.codAmount ?? 0) > 0;
    const codOk = entry.cod === "Y";
    if (cod && !codOk) return [];
    const q = new URLSearchParams({ md: "S", ss: "Delivered", d_pin: p.deliveryPincode, o_pin: p.pickupPincode, cgm: String(p.weightGrams), pt: cod ? "COD" : "Pre-paid", cod: String(p.codAmount ?? 0) });
    const ch = await httpRequest("GET", `${base}/api/kinko/v1/invoice/charges/.json?${q}`, { headers });
    const row = Array.isArray(ch.data) ? ch.data[0] : ch.data;
    const rate = Number(row?.total_amount);
    if (!Number.isFinite(rate)) throw new ProviderError("Delhivery returned no rate");
    // TODO: Delhivery gives no delivery estimate in this API — assume 5 days (zone SLA decides acceptability).
    return [{ courierName: "Delhivery", courierCode: "DELHIVERY", estimatedDays: 5, rate, codAvailable: codOk, codCharges: Number(row?.charge_COD) || 0 }];
  }

  async createShipment(p: CreateShipmentParams): Promise<ShipmentResult> {
    const { c, base, headers } = await this.ctx();
    const payload = {
      shipments: [{
        name: p.customerName, add: [p.deliveryAddress.line1, p.deliveryAddress.line2].filter(Boolean).join(", "), pin: p.deliveryAddress.pincode, city: p.deliveryAddress.city, state: p.deliveryAddress.state, country: "India",
        phone: p.customerPhone.replace(/\D/g, "").slice(-10), order: p.orderNumber, payment_mode: p.codAmount > 0 ? "COD" : "Prepaid", cod_amount: p.codAmount > 0 ? String(p.codAmount) : "0",
        total_amount: String(p.declaredValue), products_desc: p.items.map((i) => `${i.name} x${i.quantity}`).join(", ").slice(0, 200), quantity: String(p.items.reduce((s, i) => s + i.quantity, 0)),
        weight: String(p.totalWeightGrams), shipment_length: String(p.lengthCm), shipment_width: String(p.widthCm), shipment_height: String(p.heightCm),
      }],
      pickup_location: { name: c.client_id || "" },
    };
    const res = await httpRequest("POST", `${base}/api/cmu/create.json`, { headers, form: { format: "json", data: JSON.stringify(payload) } });
    const pkg = res.data?.packages?.[0];
    const awb = pkg?.waybill;
    if (!awb || pkg?.status === "Fail") throw new ProviderError(`Delhivery rejected the shipment: ${JSON.stringify(pkg?.remarks ?? res.data).slice(0, 250)}`);
    let labelUrl = "";
    try {
      const l = await httpRequest("GET", `${base}/api/p/packing_slip?wbns=${encodeURIComponent(awb)}&pdf=true`, { headers });
      labelUrl = l.data?.packages?.[0]?.pdf_download_link ?? "";
    } catch { /* label can be fetched later */ }
    return { providerShipmentId: String(pkg.refnum ?? res.data?.upload_wbn ?? awb), awb: String(awb), courierName: "Delhivery", courierCode: "DELHIVERY", labelUrl, estimatedDeliveryDate: new Date(Date.now() + 5 * 86_400_000), providerResponse: res.data };
  }

  async cancelShipment(awb: string) {
    const { base, headers } = await this.ctx();
    await httpRequest("POST", `${base}/api/p/edit`, { headers, json: { waybill: awb, cancellation: "true" } });
  }

  async requestReattempt(awb: string) {
    const { base, headers } = await this.ctx();
    await httpRequest("POST", `${base}/api/p/update`, { headers, json: { data: [{ waybill: awb, act: "RE-ATTEMPT" }] } });
  }

  async getTracking(awb: string): Promise<TrackingUpdate[]> {
    const { base, headers } = await this.ctx();
    const res = await httpRequest("GET", `${base}/api/v1/packages/json/?waybill=${encodeURIComponent(awb)}`, { headers });
    const scans: any[] = res.data?.ShipmentData?.[0]?.Shipment?.Scans ?? [];
    return scans.map((s) => this.fromScan(awb, s.ScanDetail ?? s));
  }

  private fromScan(awb: string, d: any): TrackingUpdate {
    const text = `${d.Scan ?? ""} ${d.Instructions ?? ""} ${d.ScanType === "RT" ? "RTO" : ""} ${d.ScanType === "UD" && /pending|undeliver|attempt/i.test(`${d.Scan} ${d.StatusCode}`) ? "undelivered" : ""}`;
    const cls = classifyStatus(text);
    return { awb, status: cls.status, location: d.ScannedLocation, description: String(d.Instructions || d.Scan || "").slice(0, 300), timestamp: toDate(d.ScanDateTime ?? d.StatusDateTime), isNdr: cls.isNdr, ndrReason: cls.isNdr ? String(d.Instructions || d.Scan || "Delivery attempt failed") : undefined, isDelivered: cls.isDelivered, isRto: cls.isRto };
  }

  async parseWebhook(body: any, headers: any): Promise<TrackingUpdate | null> {
    const secret = (await this.settings.credentials(this.id)).webhook_secret;
    if (!secret) throw new WebhookAuthError("webhook secret not configured");
    const got = header(headers, "x-webhook-secret") ?? header(headers, "authorization")?.replace(/^(Token|Bearer)\s+/i, "");
    if (!got || !safeEq(got, secret)) throw new WebhookAuthError("bad secret");
    const sh = body?.Shipment;
    const st = sh?.Status;
    if (!sh?.AWB || !st) return null;
    return this.fromScan(String(sh.AWB), { Scan: st.Status, Instructions: st.Instructions, ScanType: st.StatusType, ScannedLocation: st.StatusLocation, ScanDateTime: st.StatusDateTime, StatusCode: st.StatusCode });
  }
}
