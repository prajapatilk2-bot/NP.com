import { apiFetch, qs, type Paginated } from "./client";

export interface WhatsAppStatus { configured: boolean; messagesSentToday: number; failedToday: number; deliveryRate: number }
export interface WhatsAppTemplate { id: string; name: string; templateId: string; language: string; category: string; bodyText: string; paramCount: number; isActive: boolean }
export interface WhatsAppMessageRow { id: string; templateName: string; customerName: string; phone: string; status: "QUEUED" | "SENT" | "DELIVERED" | "READ" | "FAILED"; errorMessage: string | null; createdAt: string; sentAt: string | null }

export const getWhatsAppStatus = () => apiFetch<WhatsAppStatus>("/admin/whatsapp/status");
export const testWhatsApp = (phone: string, templateName: string) => apiFetch<{ success: boolean; metaMessageId?: string; error?: string }>("/admin/whatsapp/test", { method: "POST", body: { phone, templateName } });
export const listWhatsAppTemplates = () => apiFetch<WhatsAppTemplate[]>("/admin/whatsapp/templates");
export const listWhatsAppMessages = (q: { page?: number; limit?: number; status?: string } = {}) => apiFetch<Paginated<WhatsAppMessageRow>>(`/admin/whatsapp/messages${qs({ ...q })}`);
export const removeWhatsAppConsent = (customerId: string) => apiFetch<{ whatsappMarketing: boolean }>(`/admin/customers/${customerId}/consent`, { method: "POST", body: { whatsappMarketing: false } });
