import type { Metadata } from "next";
import { CampaignForm } from "@/components/advertising/CampaignForm";
import { RequireRole } from "@/components/RequireRole";

export const metadata: Metadata = { title: "Create campaign" };
export default function Page() { return <RequireRole role={["ADMIN", "MANAGER"]} fallback={<p className="text-zinc-500">You don’t have permission to create campaigns.</p>}><CampaignForm /></RequireRole>; }
