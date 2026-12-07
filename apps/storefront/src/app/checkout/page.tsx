import type { Metadata } from "next";
import { CheckoutView } from "@/components/checkout/CheckoutView";

export const metadata: Metadata = { title: "Checkout", robots: { index: false, follow: false } };

// The payment SDK (whichever gateway is active) is loaded on demand by lib/payments/launch.ts — nothing gateway-specific is preloaded here.
export default function CheckoutPage() {
  return <CheckoutView />;
}
