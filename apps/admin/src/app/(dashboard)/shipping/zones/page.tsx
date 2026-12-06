import type { Metadata } from "next";
import { ZonesView } from "@/components/shipping/ZonesView";

export const metadata: Metadata = { title: "Delivery zones" };
export default function Page() { return <ZonesView />; }
