import type { Metadata } from "next";
import { VisitorsView } from "@/components/visitors/VisitorsView";

export const metadata: Metadata = { title: "Visitors" };
export default function Page() { return <VisitorsView />; }
