import { apiFetch } from "./client";
import type { ConsentSource, ConsentState } from "@/lib/consent";

/**
 * Records a consent choice server-side. Never throws (apiFetch returns {data,error}). Only the flags the visitor actually touched
 * are sent, so the cookie banner can't overwrite a separate WhatsApp opt-in. Banner posts go unauthenticated; checkout/profile
 * posts carry the customer's token so the choice is tied to their account.
 */
export async function recordConsent(state: ConsentState, source: ConsentSource, touched: Partial<ConsentState>): Promise<void> {
  const body: Record<string, unknown> = { source };
  if (touched.analytics !== undefined) body.analytics = state.analytics;
  if (touched.marketingEmail !== undefined) body.marketingEmail = state.marketingEmail;
  if (touched.whatsappMarketing !== undefined) body.whatsappMarketing = state.whatsappMarketing;
  await apiFetch("/consent/record", { method: "POST", body, auth: source !== "banner" });
}
