import { clearUtm, utmForOrder } from "../utm";
import type { AddressInput, CreatedOrder, Order, Paginated, TrackedOrder } from "@/types/api";
import { apiFetch, qs } from "./client";

const NS = { cache: "no-store" as const };

export interface CreateOrderInput {
  cartId: string;
  shippingAddressId?: string;
  shippingAddress?: AddressInput;
  billingAddressId?: string;
  billingAddress?: AddressInput;
  notes?: string;
  paymentMethod?: "PREPAID" | "COD" | "PARTIAL_COD" | "WALLET";
  useWallet?: boolean;
  deliverySpeed?: "STANDARD" | "EXPRESS";
  tokenAmount?: number;
  tokenPaymentId?: string;
  tokenOrderId?: string;
  tokenSignature?: string;
}

/** Attaches the captured UTM params (if any) and clears them once the order exists. */
export async function createOrder(input: CreateOrderInput) {
  const utm = utmForOrder();
  const r = await apiFetch<CreatedOrder>("/orders", { ...NS, method: "POST", body: utm ? { ...input, utm } : input });
  if (!r.error) clearUtm();
  return r;
}
export const getOrders = (page = 1, limit = 10) => apiFetch<Paginated<Order>>(`/orders${qs({ page, limit })}`, NS);
export const getOrder = (orderNumber: string) => apiFetch<Order>(`/orders/${encodeURIComponent(orderNumber)}`, NS);
export const cancelOrder = (orderNumber: string) => apiFetch<Order>(`/orders/${encodeURIComponent(orderNumber)}/cancel`, { ...NS, method: "POST" });
export const trackOrder = (email: string, orderNumber: string) => apiFetch<TrackedOrder>(`/orders/track${qs({ email, orderNumber })}`, { ...NS, auth: false });
