import type { SmsEvent, SmsProviderId } from "../../common/providers/provider-keys";

export interface ISmsProvider {
  readonly id: Exclude<SmsProviderId, "disabled">;
  isConfigured(): Promise<boolean>;
  /** Phone-login OTP. */
  sendOtp(to: string, otp: string): Promise<void>;
  /** Order notifications via a DLT-approved template. `variables` = { VAR1: "...", VAR2: "..." } in template order. */
  sendTransactional(to: string, templateId: string, variables: Record<string, string>): Promise<void>;
  /** Fallback / promotional free text. */
  sendRaw(to: string, message: string): Promise<void>;
}

/** Order of the template variables (VAR1, VAR2 …) for each event. */
export const EVENT_VARS: Record<SmsEvent, readonly string[]> = {
  order_confirmed: ["orderId", "amount"],
  order_shipped: ["orderId", "courier", "awb", "trackingUrl"],
  order_ofd: ["orderId"],
  order_delivered: ["orderId", "reviewUrl"],
  cod_reminder: ["orderId", "amount"],
};

/** Reference wording for the templates to register in the provider dashboard (DLT). {x} = variable. */
export const EVENT_TEXT: Record<SmsEvent | "otp", string> = {
  otp: "Your NutroPact OTP is {otp}",
  order_confirmed: "Order #{orderId} confirmed. Amount: ₹{amount}. Track at nutropact.com/orders",
  order_shipped: "Order #{orderId} shipped via {courier}. AWB: {awb}. Track: {trackingUrl}",
  order_ofd: "Order #{orderId} is out for delivery today.",
  order_delivered: "Order #{orderId} delivered. Rate your experience: {reviewUrl}",
  cod_reminder: "Order #{orderId} arriving today. Keep ₹{amount} ready.",
};

export class SmsUnsupportedError extends Error {}

/** 10-digit Indian mobile (accepts +91 / 91 / 0 prefixes); throws on anything else. */
export function indianMobile(raw: string): string {
  let d = (raw ?? "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (!/^[6-9]\d{9}$/.test(d)) throw new Error("Invalid mobile number");
  return d;
}
