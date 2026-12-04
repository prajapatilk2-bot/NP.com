import type { Metadata } from "next";
import { RequireRole } from "@/components/RequireRole";
import { CreativeForm } from "@/components/advertising/CreativeForm";

export const metadata: Metadata = { title: "Edit creative" };
export default function Page({ params }: { params: { id: string } }) { return <RequireRole role={["ADMIN", "MANAGER"]} fallback={<p className="text-zinc-500">You don’t have permission to edit creatives.</p>}><CreativeForm id={params.id} /></RequireRole>; }
