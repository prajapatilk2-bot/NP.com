import type { Metadata } from "next";
import { ActiveShipments } from "@/components/shipping/ActiveShipments";

export const metadata: Metadata = { title: "Active shipments" };
export default function Page() { return <ActiveShipments />; }
