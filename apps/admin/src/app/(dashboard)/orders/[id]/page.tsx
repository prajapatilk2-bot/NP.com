import type { Metadata } from "next";
import { OrderDetailView } from "@/components/orders/OrderDetailView";

export const metadata: Metadata = { title: "Order" };
export default function Page({ params }: { params: { id: string } }) { return <OrderDetailView id={params.id} />; }
