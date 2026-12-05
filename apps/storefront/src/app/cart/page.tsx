import type { Metadata } from "next";
import { CartView } from "@/components/cart/CartView";
import { SITE_URL } from "@/lib/site";
import { breadcrumbSchema } from "@/lib/structured-data";

export const metadata: Metadata = { title: "Your Cart", robots: { index: false, follow: false } };

export default function CartPage() {
  return (
    <>
      {breadcrumbSchema([{ name: "Home", url: SITE_URL }, { name: "Cart", url: `${SITE_URL}/cart` }])}
      <CartView />
    </>
  );
}
