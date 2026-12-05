import type { Metadata } from "next";
import { PredictiveView } from "@/components/predictive/PredictiveView";

export const metadata: Metadata = { title: "Predictive Analytics" };
export default function Page() { return <PredictiveView />; }
