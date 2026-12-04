import type { Metadata } from "next";
import Script from "next/script";
import { CheckoutView } from "@/components/checkout/CheckoutView";

export const metadata: Metadata = { title: "Checkout", robots: { index: false, follow: false } };

export default function CheckoutPage() {
  return (
    <>
      <CheckoutView />
      {/* Razorpay loads only on /checkout, after the page is idle. useRazorpay also lazy-loads it if the user pays first. */}
      <Script id="razorpay-checkout" src="https://checkout.razorpay.com/v1/checkout.js" strategy="lazyOnload" />
    </>
  );
}
