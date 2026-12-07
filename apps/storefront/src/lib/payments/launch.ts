/**
 * Gateway drivers for the browser. This is the ONLY place that knows about individual gateways' SDKs/forms; the checkout hook and view
 * are gateway-agnostic and just call `launchPayment(session)` with what the API returned (`mode` = "sdk" | "redirect").
 */
export interface PaymentSession {
  gateway: string;
  mode: "sdk" | "redirect";
  gatewayOrderId: string;
  paymentUrl?: string;
  checkoutData?: Record<string, unknown>;
  publicKey?: string;
  amount: number; // paise
  currency: string;
}
export type LaunchOutcome =
  | { status: "paid"; gatewayOrderId: string; paymentId?: string; signature?: string }
  | { status: "failed" | "dismissed" | "error"; message: string };
export interface LaunchOptions { description: string; customer?: { name?: string; email?: string; phone?: string }; /** Redirect gateways leave the site: persist anything needed to resume first. */ beforeRedirect?: () => void }

/** Normalises both API shapes (full payment and token payment; Razorpay still carries its legacy field names). */
export function toSession(d: { gateway?: string; mode?: "sdk" | "redirect"; gatewayOrderId?: string; razorpayOrderId?: string; paymentUrl?: string; checkoutData?: Record<string, unknown>; publicKey?: string; keyId?: string; amount: number; currency: string }): PaymentSession {
  return { gateway: d.gateway ?? "razorpay", mode: d.mode ?? "sdk", gatewayOrderId: d.gatewayOrderId ?? d.razorpayOrderId ?? "", paymentUrl: d.paymentUrl, checkoutData: d.checkoutData, publicKey: d.publicKey ?? d.keyId, amount: d.amount, currency: d.currency };
}

const UNAVAILABLE = "Could not load the payment window. Check your connection and try again.";

function loadScript(id: string, src: string, ready: () => boolean): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (ready()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.getElementById(id) as HTMLScriptElement | null;
    const script = existing ?? Object.assign(document.createElement("script"), { id, src, async: true });
    script.addEventListener("load", () => resolve(ready()));
    script.addEventListener("error", () => resolve(false));
    if (!existing) document.body.appendChild(script);
    setTimeout(() => ready() && resolve(true), 50);
  });
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void };
    Cashfree?: (o: { mode: string }) => { checkout: (o: { paymentSessionId: string; redirectTarget: string }) => Promise<{ error?: { message?: string }; paymentDetails?: unknown }> };
  }
}

async function razorpay(s: PaymentSession, o: LaunchOptions): Promise<LaunchOutcome> {
  if (!(await loadScript("razorpay-checkout", "https://checkout.razorpay.com/v1/checkout.js", () => !!window.Razorpay)) || !window.Razorpay) return { status: "error", message: UNAVAILABLE };
  return new Promise<LaunchOutcome>((resolve) => {
    const instance = new window.Razorpay!({
      key: s.publicKey || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID, amount: s.amount, currency: s.currency, order_id: s.gatewayOrderId, name: "NutroPact", description: o.description,
      prefill: { name: o.customer?.name, email: o.customer?.email, contact: o.customer?.phone },
      theme: { color: "#FF6B00" },
      modal: { ondismiss: () => resolve({ status: "dismissed", message: "Payment was cancelled. You can try again." }) },
      handler: (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => resolve({ status: "paid", gatewayOrderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
    });
    instance.on("payment.failed", (r) => resolve({ status: "failed", message: r.error?.description ?? "Payment failed. Please try again." }));
    instance.open();
  });
}

async function cashfree(s: PaymentSession): Promise<LaunchOutcome> {
  const sessionId = String(s.checkoutData?.paymentSessionId ?? "");
  if (!sessionId) return { status: "error", message: "This payment method is not available right now." };
  if (!(await loadScript("cashfree-sdk", "https://sdk.cashfree.com/js/v3/cashfree.js", () => !!window.Cashfree)) || !window.Cashfree) return { status: "error", message: UNAVAILABLE };
  const result = await window.Cashfree({ mode: s.checkoutData?.mode === "production" ? "production" : "sandbox" }).checkout({ paymentSessionId: sessionId, redirectTarget: "_modal" });
  if (result.error) return { status: "failed", message: result.error.message ?? "Payment failed. Please try again." };
  return { status: "paid", gatewayOrderId: s.gatewayOrderId }; // the SERVER confirms it by asking the gateway — never trust this alone
}

/** PayU / CCAvenue: POST the signed fields to the gateway. The browser leaves the site; the API's return URL brings it back. */
function redirect(s: PaymentSession, o: LaunchOptions): Promise<LaunchOutcome> {
  if (!s.paymentUrl || !s.checkoutData) return Promise.resolve({ status: "error", message: "This payment method is not available right now." });
  o.beforeRedirect?.();
  const form = Object.assign(document.createElement("form"), { method: "POST", action: s.paymentUrl });
  form.style.display = "none";
  for (const [k, v] of Object.entries(s.checkoutData)) form.appendChild(Object.assign(document.createElement("input"), { type: "hidden", name: k, value: String(v) }));
  document.body.appendChild(form);
  form.submit();
  return new Promise<LaunchOutcome>(() => {}); // never resolves: the page navigates away
}

export function launchPayment(s: PaymentSession, o: LaunchOptions): Promise<LaunchOutcome> {
  if (s.mode === "redirect") return redirect(s, o);
  if (s.gateway === "razorpay") return razorpay(s, o);
  if (s.gateway === "cashfree") return cashfree(s);
  return Promise.resolve({ status: "error", message: "This payment method is not available right now." });
}
