import type { Metadata } from "next";
import { TrackOrderForm } from "@/components/account/TrackOrderForm";

export const metadata: Metadata = { title: "Track Your Order", description: "Check the status of your NutroPact order.", alternates: { canonical: "/track-order" } };

export default function TrackOrderPage() {
  return <TrackOrderForm />;
}
