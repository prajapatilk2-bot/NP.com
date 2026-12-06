import type { Metadata } from "next";
import { ShippingDashboard } from "@/components/shipping/ShippingDashboard";

export const metadata: Metadata = { title: "Shipping" };
export default function Page() { return <ShippingDashboard />; }
