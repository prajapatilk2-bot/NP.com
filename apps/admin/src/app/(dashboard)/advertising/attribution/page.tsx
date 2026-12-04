import type { Metadata } from "next";
import { AttributionReport } from "@/components/advertising/AttributionReport";

export const metadata: Metadata = { title: "Attribution" };
export default function Page() { return <AttributionReport />; }
