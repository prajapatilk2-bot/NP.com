import type { Metadata } from "next";
import { SecurityAuditLogView } from "@/components/security/AuditLogView";

export const metadata: Metadata = { title: "Security audit log" };
export default function Page() { return <SecurityAuditLogView />; }
