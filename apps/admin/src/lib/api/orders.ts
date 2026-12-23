import type { FulfillmentStatus, OrderDetail, OrderListRow, OrderStatus, PaymentStatus } from "@/types/api";
import { apiFetch, qs, type Paginated } from "./client";

export interface AdminOrderQuery { page?: number; limit?: number; status?: OrderStatus | ""; paymentStatus?: PaymentStatus | ""; dateFrom?: string; dateTo?: string; search?: string }
export const listOrders = (q: AdminOrderQuery = {}) => apiFetch<Paginated<OrderListRow>>(`/admin/orders${qs({ ...q })}`);
export const getOrder = (id: string) => apiFetch<OrderDetail>(`/admin/orders/${id}`);
export const updateOrderStatus = (id: string, status: OrderStatus, note?: string) => apiFetch<OrderDetail>(`/admin/orders/${id}/status`, { method: "PATCH", body: { status, note: note || undefined } });
export const updateFulfillment = (id: string, fulfillmentStatus: FulfillmentStatus, trackingNumber?: string) => apiFetch<OrderDetail>(`/admin/orders/${id}/fulfillment`, { method: "PATCH", body: { fulfillmentStatus, trackingNumber: trackingNumber || undefined } });
export const addOrderNote = (id: string, note: string) => apiFetch<{ internalNotes: { note: string; adminId: string; createdAt: string }[] }>(`/admin/orders/${id}/notes`, { method: "POST", body: { note } });
// Refunds live on the payments controller (ADMIN / SUPER_ADMIN only).
export const refundOrder = (orderId: string, amount: number, reason: string, destination: "ORIGINAL" | "WALLET" = "ORIGINAL") => apiFetch<unknown>(`/admin/payments/${orderId}/refund`, { method: "POST", body: { amount, reason, destination } });
