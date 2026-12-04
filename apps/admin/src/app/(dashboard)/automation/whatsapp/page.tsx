import type { Metadata } from "next";
import { WhatsAppSettings } from "@/components/automation/WhatsAppSettings";

export const metadata: Metadata = { title: "WhatsApp" };
export default function Page() { return <WhatsAppSettings />; }
