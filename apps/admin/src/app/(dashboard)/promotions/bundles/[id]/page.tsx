import type { Metadata } from "next";
import { BundleForm } from "@/components/promotions/forms";

export const metadata: Metadata = { title: "Edit bundle" };
export default function Page({ params }: { params: { id: string } }) { return <BundleForm id={params.id} />; }
