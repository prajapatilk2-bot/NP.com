import { apiFetch, qs, type Paginated } from "./client";

export type ProviderType = "SHIPROCKET" | "DELHIVERY" | "CUSTOM";
export interface Provider { id: string; name: string; type: ProviderType; isEnabled: boolean; priority: number; configured?: boolean; _count?: { shipments: number } }
export interface CredentialField { key: string; label: string; secret: boolean; isSet: boolean; hint: string | null }
export interface ProviderDetail extends Provider { credentials: CredentialField[] }
export interface Packaging { id: string; name: string; lengthCm: number; widthCm: number; heightCm: number; weightGrams: number; maxWeightGrams: number; stock: number; reorderLevel: number; isActive: boolean; costPrice: number }
export interface Zone {
  id: string; name: string; zoneType: "METRO" | "TIER2" | "TIER3" | "REST"; pincodeFrom: string | null; pincodeTo: string | null; maxDeliveryDays: number;
  pincodes: string[]; states: string[]; isActive: boolean; priority: number;
  /** Delivery charges in paise; null = use the global rule (Payments & Delivery). */
  standardChargePaise: number | null; expressChargePaise: number | null; freeAbovePaise: number | null;
  etaText: string | null; expressEtaText: string | null; codAvailable: boolean;
}
export interface ZoneImportResult { dryRun: boolean; applied: boolean; created: number; updated: number; errors: { line: number; message: string }[]; preview: { name: string; action: "create" | "update"; pincodes: number; states: string[]; standardChargePaise: number | null; codAvailable: boolean }[] }
export interface ShippingStats { pendingVerification: number; inTransit: number; deliveredToday: number; ndrOpen: number; rtoThisWeek: number; unconfirmedCod: number; lowStockPackaging: number }
export interface ShippingSettings { default_sla_days: number; pickup_pincode: string; staff_whatsapp: string; partial_cod_enabled: boolean; partial_cod_type: "fixed" | "percentage"; partial_cod_fixed_amount: number; partial_cod_percentage: number; partial_cod_label: string; cod_enabled: boolean }

export interface TrackingEvent { id: string; status: string; location: string | null; description: string | null; timestamp: string }
export interface ShipmentOrder { id: string; orderNumber: string; status: string; paymentMethod: string; paymentStatus: string; totalAmount: string | number; shippingAddress: { firstName?: string; lastName?: string; phone?: string; city?: string; pincode?: string } | null; guestEmail: string | null; customer: { firstName: string; lastName: string; email: string; phone: string | null } | null; items: { name: string; quantity: number }[]; refunds?: { id: string; amount: string; status: string }[] }
export interface Shipment {
  id: string; orderId: string; status: string; awb: string | null; courierName: string | null; courierCode: string | null; labelUrl: string | null; invoiceUrl: string | null; trackingUrl: string | null;
  totalWeightGrams: number | null; needsManualPackaging: boolean; estimatedDeliveryDate: string | null; createdAt: string; updatedAt: string; restockedAt?: string | null; providerResponse?: { error?: string } | null;
  order: ShipmentOrder; packaging: { id: string; name: string } | null; provider: { id: string; name: string; type: string } | null;
  trackingEvents?: TrackingEvent[]; lastUpdate?: string; restocked?: boolean; refundable?: boolean;
}
export interface Ndr { id: string; shipmentId: string; reason: string; attempts: number; status: string; customerNotifiedAt: string | null; createdAt: string; shipment: { id: string; awb: string | null; courierName: string | null; order: { id: string; orderNumber: string } } }
export interface Unconfirmed { id: string; orderId: string; phone: string; status: string; sentAt: string; actionable: boolean; order: { id: string; orderNumber: string; status: string; totalAmount: string; guestPhone: string | null; shippingAddress: { phone?: string; firstName?: string; lastName?: string } | null; customer: { firstName: string; lastName: string; phone: string | null } | null } }

const B = "/admin/shipping";
export const getShippingStats = () => apiFetch<ShippingStats>(`${B}/stats`);
export const getShippingSettings = () => apiFetch<ShippingSettings>(`${B}/settings`);
export const updateShippingSettings = (b: Partial<ShippingSettings>) => apiFetch<ShippingSettings>(`${B}/settings`, { method: "PATCH", body: b });

export const listProviders = () => apiFetch<Provider[]>(`${B}/providers`);
export const getProvider = (id: string) => apiFetch<ProviderDetail>(`${B}/providers/${id}`);
export const createProvider = (b: { name: string; type: ProviderType; priority?: number }) => apiFetch<Provider>(`${B}/providers`, { method: "POST", body: b });
export const updateProvider = (id: string, b: { name?: string; priority?: number }) => apiFetch<Provider>(`${B}/providers/${id}`, { method: "PATCH", body: b });
export const configureProvider = (id: string, fields: Record<string, string>) => apiFetch<{ credentials: CredentialField[] }>(`${B}/providers/${id}/configure`, { method: "POST", body: { fields } });
export const testProvider = (id: string) => apiFetch<{ ok: boolean; message: string }>(`${B}/providers/${id}/test`, { method: "POST" });
export const setProviderEnabled = (id: string, enabled: boolean) => apiFetch<Provider>(`${B}/providers/${id}/${enabled ? "enable" : "disable"}`, { method: "PATCH" });
export const deleteProvider = (id: string) => apiFetch<unknown>(`${B}/providers/${id}`, { method: "DELETE" });

export const listPackaging = () => apiFetch<Packaging[]>(`${B}/packaging`);
export const createPackaging = (b: Omit<Packaging, "id" | "isActive"> & { isActive?: boolean }) => apiFetch<Packaging>(`${B}/packaging`, { method: "POST", body: b });
export const updatePackaging = (id: string, b: Partial<Packaging>) => apiFetch<Packaging>(`${B}/packaging/${id}`, { method: "PATCH", body: b });
export const adjustPackagingStock = (id: string, adjustment: number) => apiFetch<Packaging>(`${B}/packaging/${id}/stock`, { method: "PATCH", body: { adjustment } });
export const deletePackaging = (id: string) => apiFetch<unknown>(`${B}/packaging/${id}`, { method: "DELETE" });

export const listZones = () => apiFetch<Zone[]>(`${B}/zones`);
export const createZone = (b: Omit<Zone, "id">) => apiFetch<Zone>(`${B}/zones`, { method: "POST", body: b });
export const updateZone = (id: string, b: Partial<Omit<Zone, "id">>) => apiFetch<Zone>(`${B}/zones/${id}`, { method: "PATCH", body: b });
export const importZones = (csv: string, dryRun: boolean) => apiFetch<ZoneImportResult>(`${B}/zones/import`, { method: "POST", body: { csv, dryRun } });
export const deleteZone = (id: string) => apiFetch<unknown>(`${B}/zones/${id}`, { method: "DELETE" });

export const listShipments = (q: { page?: number; limit?: number; status?: string } = {}) => apiFetch<Paginated<Shipment>>(`${B}/shipments${qs({ ...q })}`);
export const getVerificationQueue = () => apiFetch<Shipment[]>(`${B}/shipments/verification-queue`);
export const getActiveShipments = (status?: string) => apiFetch<Shipment[]>(`${B}/shipments/active${qs({ status })}`);
export const verifyShipment = (id: string) => apiFetch<Shipment>(`${B}/shipments/${id}/verify`, { method: "PATCH" });
export const handToCourier = (id: string) => apiFetch<Shipment>(`${B}/shipments/${id}/hand-to-courier`, { method: "PATCH" });
export const markShipmentDelivered = (id: string) => apiFetch<Shipment>(`${B}/shipments/${id}/delivered`, { method: "PATCH" });
export const flagManual = (id: string) => apiFetch<Shipment>(`${B}/shipments/${id}/flag-manual`, { method: "PATCH" });
export const overrideCourier = (id: string, b: { courierCode: string; courierName: string }) => apiFetch<Shipment>(`${B}/shipments/${id}/override-courier`, { method: "PATCH", body: b });

export const listNdr = () => apiFetch<Ndr[]>(`${B}/ndr`);
export const ndrReattempt = (id: string) => apiFetch<Ndr>(`${B}/ndr/${id}/reattempt`, { method: "POST" });
export const ndrRto = (id: string) => apiFetch<Ndr>(`${B}/ndr/${id}/rto`, { method: "POST" });
export const listRto = () => apiFetch<Shipment[]>(`${B}/rto`);
export const rtoRestock = (shipmentId: string) => apiFetch<unknown>(`${B}/rto/${shipmentId}/restock`, { method: "POST" });
export const rtoRefund = (shipmentId: string) => apiFetch<unknown>(`${B}/rto/${shipmentId}/refund`, { method: "POST" });
export const listUnconfirmed = () => apiFetch<Unconfirmed[]>(`${B}/unconfirmed`);
export const confirmUnconfirmed = (orderId: string) => apiFetch<unknown>(`${B}/unconfirmed/${orderId}/manually-confirm`, { method: "POST" });
export const cancelUnconfirmed = (orderId: string) => apiFetch<unknown>(`${B}/unconfirmed/${orderId}/cancel`, { method: "POST" });

export const setProductDimensions = (id: string, b: { lengthCm: number; widthCm: number; heightCm: number; weightGrams: number }) => apiFetch<unknown>(`/admin/products/${id}/dimensions`, { method: "PATCH", body: b });
