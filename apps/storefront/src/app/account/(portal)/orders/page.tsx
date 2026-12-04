import type { Metadata } from "next";
import { OrdersView } from "@/components/account/OrdersView";

export const metadata: Metadata = { title: "My Orders" };

export default function Page({ searchParams }: { searchParams: { page?: string } }) {
  return <OrdersView page={Math.max(1, Number(searchParams.page) || 1)} />;
}
