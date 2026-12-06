import type { Metadata } from "next";
import { SleepingAdForm } from "@/components/marketing/SleepingAdForm";

export const metadata: Metadata = { title: "Edit sleeping ad" };
export default function Page({ params }: { params: { id: string } }) { return <SleepingAdForm id={params.id} />; }
