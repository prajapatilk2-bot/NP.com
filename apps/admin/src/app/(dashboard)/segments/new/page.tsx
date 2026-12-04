import type { Metadata } from "next";
import { RequireRole } from "@/components/RequireRole";
import { SegmentForm } from "@/components/segments/SegmentForm";

export const metadata: Metadata = { title: "New segment" };
export default function Page() { return <RequireRole role={["ADMIN", "MANAGER"]} fallback={<p className="text-zinc-500">You don’t have permission to create segments.</p>}><SegmentForm /></RequireRole>; }
