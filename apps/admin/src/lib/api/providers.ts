import { apiFetch } from "./client";

export interface ProviderInfo { id: string; label?: string; mode?: string; configured: boolean }
export interface ProviderStatus {
  payment: { active: string; providers: ProviderInfo[] };
  sms: { active: string; providers: ProviderInfo[] };
  whatsapp: { active: string; providers: ProviderInfo[] };
}
export interface ProviderTestResult { ok?: boolean; success?: boolean; message?: string; error?: string; note?: string; skipped?: string; provider?: string; channel?: string }

export const getProviderStatus = () => apiFetch<ProviderStatus>("/admin/providers/status");
export const testPaymentGateway = (gateway: string) => apiFetch<ProviderTestResult>("/admin/payments/test-gateway", { method: "POST", body: { gateway } });
export const testSms = (phone?: string) => apiFetch<ProviderTestResult>("/admin/sms/test", { method: "POST", body: phone ? { phone } : {} });
export const testWhatsAppProvider = () => apiFetch<ProviderTestResult>("/admin/whatsapp/test-provider", { method: "POST", body: {} });
