import type { Metadata } from "next";
import { WorkflowEditor } from "@/components/automation/WorkflowEditor";

export const metadata: Metadata = { title: "Workflow" };
export default function Page({ params }: { params: { id: string } }) { return <WorkflowEditor id={params.id} />; }
