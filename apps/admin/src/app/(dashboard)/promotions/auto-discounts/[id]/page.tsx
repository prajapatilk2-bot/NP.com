import type { Metadata } from "next";
import { AutoDiscountForm } from "@/components/promotions/forms";

export const metadata: Metadata = { title: "Edit auto-discount" };
export default function Page({ params }: { params: { id: string } }) { return <AutoDiscountForm id={params.id} />; }
