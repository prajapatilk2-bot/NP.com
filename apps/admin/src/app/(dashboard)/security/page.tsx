import type { Metadata } from "next";
import { SecurityDashboardView } from "@/components/security/SecurityDashboard";

export const metadata: Metadata = { title: "Security" };
export default function Page() { return <SecurityDashboardView />; }
