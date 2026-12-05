import type { CustomerDetail, CustomerRow } from "@/types/api";
import { apiFetch, qs, type Paginated } from "./client";

export const listCustomers = (q: { page?: number; limit?: number; search?: string; createdFrom?: string; createdTo?: string; rfmSegment?: string } = {}) => apiFetch<Paginated<CustomerRow>>(`/admin/customers${qs({ ...q })}`);
export const getCustomer = (id: string) => apiFetch<CustomerDetail>(`/admin/customers/${id}`);
