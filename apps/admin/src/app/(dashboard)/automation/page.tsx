import type { Metadata } from "next";
import { AutomationDashboard } from "@/components/automation/AutomationDashboard";

export const metadata: Metadata = { title: "Automation" };
export default function Page() { return <AutomationDashboard />; }
