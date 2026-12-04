import type { Metadata } from "next";
import { WorkflowEditor } from "@/components/automation/WorkflowEditor";

export const metadata: Metadata = { title: "New workflow" };
export default function Page() { return <WorkflowEditor />; }
