import type { InventoryRow, LowStockRow, Warehouse } from "@/types/api";
import { apiFetch, qs, type Paginated } from "./client";

export const listInventory = (q: { page?: number; limit?: number; lowStock?: boolean; warehouseId?: string; search?: string } = {}) => apiFetch<Paginated<InventoryRow>>(`/admin/inventory${qs({ ...q })}`);
export const getLowStock = (q: { page?: number; limit?: number } = {}) => apiFetch<Paginated<LowStockRow>>(`/admin/inventory/low-stock${qs({ ...q })}`);
export const adjustStock = (variantId: string, body: { warehouseId: string; adjustment: number; reason: string }) => apiFetch<unknown>(`/admin/inventory/${variantId}/adjust`, { method: "PATCH", body });
export const listWarehouses = () => apiFetch<Warehouse[]>("/admin/warehouses");
export const createWarehouse = (b: { name: string; address?: Record<string, unknown>; isActive?: boolean }) => apiFetch<Warehouse>("/admin/warehouses", { method: "POST", body: b });
export const updateWarehouse = (id: string, b: { name?: string; address?: Record<string, unknown>; isActive?: boolean }) => apiFetch<Warehouse>(`/admin/warehouses/${id}`, { method: "PATCH", body: b });
