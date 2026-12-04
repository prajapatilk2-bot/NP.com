import type { Metadata } from "next";
import { SuccessView } from "@/components/checkout/SuccessView";

export const metadata: Metadata = { title: "Order Confirmed", robots: { index: false, follow: false } };

export default function Page({ params }: { params: { orderNumber: string } }) {
  return <SuccessView orderNumber={params.orderNumber} />;
}
