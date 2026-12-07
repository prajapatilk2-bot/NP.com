import type { Metadata } from "next";
import { AutoDiscountForm } from "@/components/promotions/forms";

export const metadata: Metadata = { title: "New auto-discount" };
export default function Page() { return <AutoDiscountForm />; }
