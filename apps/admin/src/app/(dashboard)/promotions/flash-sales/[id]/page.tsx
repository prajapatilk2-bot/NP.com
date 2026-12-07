import type { Metadata } from "next";
import { FlashSaleForm } from "@/components/promotions/forms";

export const metadata: Metadata = { title: "Edit flash sale" };
export default function Page({ params }: { params: { id: string } }) { return <FlashSaleForm id={params.id} />; }
