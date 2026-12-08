import { apiFetch, unwrap } from "@/lib/api/client";

export interface BirthdayConfig {
  id: string;
  enabled: boolean;
  daysBeforeBirthday: number;
  reminderHours: number;
  skipAfterHours: number;
  messageTemplate: string;
  bundleItems: Array<{ id: string; productId: string; quantity: number; product: { id: string; name: string } }>;
}

export interface BirthdayGiftOrder {
  id: string;
  customerId: string;
  birthdayYear: number;
  status: "PENDING_CONFIRMATION" | "CONFIRMED" | "SKIPPED" | "CANCELLED";
  confirmedAt: string | null;
  skippedAt: string | null;
  createdAt: string;
  customer: { firstName: string; lastName: string | null; phone: string | null };
}

export interface UpcomingBirthday {
  id: string;
  firstName: string;
  lastName: string | null;
  phone: string | null;
  dateOfBirth: string;
  nextBirthday: string;
}

export const getBirthdayConfig = () =>
  unwrap(apiFetch<BirthdayConfig | null>("/admin/birthday/config"));

export const updateBirthdayConfig = (data: Partial<BirthdayConfig>) =>
  unwrap(apiFetch<BirthdayConfig>("/admin/birthday/config", { method: "PUT", body: JSON.stringify(data) }));

export const getUpcomingBirthdays = (days = 14) =>
  unwrap(apiFetch<UpcomingBirthday[]>(`/admin/birthday/upcoming?days=${days}`));

export const getGiftOrders = (page = 1, limit = 20) =>
  unwrap(apiFetch<{ data: BirthdayGiftOrder[]; total: number }>(`/admin/birthday/orders?page=${page}&limit=${limit}`));

export const skipGiftOrder = (id: string) =>
  unwrap(apiFetch<BirthdayGiftOrder>(`/admin/birthday/orders/${id}/skip`, { method: "PATCH" }));

export const triggerBirthdayScan = () =>
  unwrap(apiFetch<{ queued: boolean }>("/admin/birthday/trigger-scan", { method: "POST" }));
