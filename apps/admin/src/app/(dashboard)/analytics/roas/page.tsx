import type { Metadata } from "next";
import { RoasView } from "@/components/analytics/RoasView";

export const metadata: Metadata = { title: "ROAS & ROI" };
export default function Page() { return <RoasView />; }
