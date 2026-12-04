import type { Metadata } from "next";
import { RequireRole } from "@/components/RequireRole";
import { SegmentForm } from "@/components/segments/SegmentForm";

export const metadata: Metadata = { title: "Edit segment" };
export default function Page({ params }: { params: { id: string } }) { return <RequireRole role={["ADMIN", "MANAGER"]} fallback={<p className="text-zinc-500">You don’t have permission to edit segments.</p>}><SegmentForm id={params.id} /></RequireRole>; }
