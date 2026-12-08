import type { Metadata } from "next";
import { LiveView } from "@/components/analytics/LiveView";

export const metadata: Metadata = { title: "Live Visitors" };
export default function Page() { return <LiveView />; }
