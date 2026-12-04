import type { Metadata } from "next";
import { AuditLogsView } from "@/components/settings/AuditLogsView";

export const metadata: Metadata = { title: "Audit Logs" };
export default function Page() { return <AuditLogsView />; }
