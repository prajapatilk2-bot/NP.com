import type { ShippingProviderType } from "@nutropact/database";

export interface CourierRate {
  courierName: string;
  courierCode: string;
  estimatedDays: number;
  rate: number; // INR, inclusive of all charges
  codAvailable: boolean;
  codCharges: number;
}

export interface ShipmentResult {
  providerShipmentId: string;
  awb: string;
  courierName: string;
  courierCode: string;
  labelUrl: string;
  estimatedDeliveryDate: Date;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  providerResponse: any;
}

export interface TrackingUpdate {
  awb: string;
  /** Normalised: see TRACK in shipping.constants (raw courier text is in `description`). */
  status: string;
  location?: string;
  description?: string;
  timestamp: Date;
  isNdr: boolean;
  ndrReason?: string;
  isDelivered: boolean;
  isRto: boolean;
}

export interface CreateShipmentParams {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  deliveryAddress: { line1: string; line2?: string; city: string; state: string; pincode: string; country: string };
  items: Array<{ name: string; sku: string; quantity: number; unitPrice: number; weightGrams: number }>;
  totalWeightGrams: number;
  declaredValue: number;
  codAmount: number; // 0 for prepaid, remaining for partial COD
  courierCode: string;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  /** Not in the original spec: the pickup pincode is needed by Shiprocket's order payload. */
  pickupPincode?: string;
}

export interface IShippingProvider {
  readonly type: ShippingProviderType;
  isConfigured(): Promise<boolean>;
  /** Returns all available couriers with rates and ETDs; [] if the pincode is not serviceable. */
  checkServiceability(params: { pickupPincode: string; deliveryPincode: string; weightGrams: number; codAmount?: number }): Promise<CourierRate[]>;
  createShipment(params: CreateShipmentParams): Promise<ShipmentResult>;
  cancelShipment(awb: string): Promise<void>;
  getTracking(awb: string): Promise<TrackingUpdate[]>;
  /** null = not from this provider / not a tracking event. `rawBody` (when available) is used for HMAC checks. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parseWebhook(body: any, headers: any, rawBody?: Buffer): Promise<TrackingUpdate | null> | TrackingUpdate | null;

  // Extensions used by the automation / admin UI.
  /** null = provider has no wallet concept (check skipped). */
  getWalletBalance(): Promise<number | null>;
  testConnection(): Promise<{ ok: boolean; message: string }>;
  /** Throws if the provider cannot do it (staff then handle manually). */
  requestReattempt(awb: string): Promise<void>;
}

export class ProviderError extends Error {
  constructor(message: string, public readonly status = 0) { super(message); }
}

/** Thrown by parseWebhook when the request is not authenticated (missing/invalid secret or signature). */
export class WebhookAuthError extends Error {}
