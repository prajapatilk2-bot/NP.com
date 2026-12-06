import type { Metadata } from "next";
import { SleepingAdsView } from "@/components/marketing/SleepingAdsView";

export const metadata: Metadata = { title: "Sleeping Ads" };
export default function Page() { return <SleepingAdsView />; }
