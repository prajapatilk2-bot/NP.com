import type { Metadata } from "next";
import { CampaignForm } from "@/components/advertising/CampaignForm";
import { RequireRole } from "@/components/RequireRole";

export const metadata: Metadata = { title: "Edit campaign" };
export default function Page({ params }: { params: { id: string } }) { return <RequireRole role={["ADMIN", "MANAGER"]} fallback={<p className="text-zinc-500">You don’t have permission to edit campaigns.</p>}><CampaignForm id={params.id} /></RequireRole>; }
