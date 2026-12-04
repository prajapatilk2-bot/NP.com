import type { Metadata } from "next";
import { Customer360View } from "@/components/customers/Customer360View";

export const metadata: Metadata = { title: "Customer 360" };
export default function Page({ params }: { params: { id: string } }) { return <Customer360View id={params.id} />; }
