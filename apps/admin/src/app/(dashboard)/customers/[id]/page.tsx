import type { Metadata } from "next";
import { CustomerDetailView } from "@/components/customers/CustomerDetailView";

export const metadata: Metadata = { title: "Customer" };
export default function Page({ params }: { params: { id: string } }) { return <CustomerDetailView id={params.id} />; }
