import type { Metadata } from "next";
import { CampaignsList } from "@/components/advertising/CampaignsList";

export const metadata: Metadata = { title: "Campaigns" };
export default function Page() { return <CampaignsList />; }
