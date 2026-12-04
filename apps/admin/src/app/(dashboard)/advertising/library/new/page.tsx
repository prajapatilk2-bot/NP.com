import type { Metadata } from "next";
import { RequireRole } from "@/components/RequireRole";
import { CreativeForm } from "@/components/advertising/CreativeForm";

export const metadata: Metadata = { title: "Create creative" };
export default function Page() { return <RequireRole role={["ADMIN", "MANAGER"]} fallback={<p className="text-zinc-500">You don’t have permission to edit creatives.</p>}><CreativeForm /></RequireRole>; }
