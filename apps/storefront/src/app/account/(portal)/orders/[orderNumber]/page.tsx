import type { Metadata } from "next";
import { OrderDetailView } from "@/components/account/OrderDetailView";

export async function generateMetadata({ params }: { params: { orderNumber: string } }): Promise<Metadata> {
  return { title: `Order ${params.orderNumber}` };
}

export default function Page({ params }: { params: { orderNumber: string } }) {
  return <OrderDetailView orderNumber={params.orderNumber} />;
}
