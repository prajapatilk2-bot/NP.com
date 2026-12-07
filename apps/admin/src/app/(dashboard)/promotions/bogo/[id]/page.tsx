import type { Metadata } from "next";
import { BogoForm } from "@/components/promotions/forms";

export const metadata: Metadata = { title: "Edit bogo offer" };
export default function Page({ params }: { params: { id: string } }) { return <BogoForm id={params.id} />; }
