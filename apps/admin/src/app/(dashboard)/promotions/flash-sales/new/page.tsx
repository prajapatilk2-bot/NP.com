import type { Metadata } from "next";
import { FlashSaleForm } from "@/components/promotions/forms";

export const metadata: Metadata = { title: "New flash sale" };
export default function Page() { return <FlashSaleForm />; }
