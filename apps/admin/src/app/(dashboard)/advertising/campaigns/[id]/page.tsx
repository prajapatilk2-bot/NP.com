import type { Metadata } from "next";
import { CampaignDetail } from "@/components/advertising/CampaignDetail";

export const metadata: Metadata = { title: "Campaign" };
export default function Page({ params }: { params: { id: string } }) { return <CampaignDetail id={params.id} />; }
