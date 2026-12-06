import type { Metadata } from "next";
import { SleepingAdForm } from "@/components/marketing/SleepingAdForm";

export const metadata: Metadata = { title: "New sleeping ad" };
export default function Page() { return <SleepingAdForm />; }
