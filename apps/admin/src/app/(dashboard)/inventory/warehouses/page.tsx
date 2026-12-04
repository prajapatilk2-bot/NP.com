import type { Metadata } from "next";
import { WarehousesView } from "@/components/inventory/WarehousesView";

export const metadata: Metadata = { title: "Warehouses" };
export default function Page() { return <WarehousesView />; }
