import type { Metadata } from "next";
import { headers } from "next/headers";
import Script from "next/script";
import { CheckoutView } from "@/components/checkout/CheckoutView";

export const metadata: Metadata = { title: "Checkout", robots: { index: false, follow: false } };

export default function CheckoutPage() {
  const nonce = headers().get("x-nonce") ?? undefined;
  return (
    <>
      <CheckoutView />
      {/* Razorpay loads only on /checkout, after the page is idle. useRazorpay also lazy-loads it if the user pays first. */}
      <Script nonce={nonce} id="razorpay-checkout" src="https://checkout.razorpay.com/v1/checkout.js" strategy="lazyOnload" />
    </>
  );
}
