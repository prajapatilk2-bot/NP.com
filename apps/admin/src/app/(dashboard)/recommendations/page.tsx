import type { Metadata } from "next";
import { RecommendationsDashboard } from "@/components/recommendations/RecommendationsDashboard";

export const metadata: Metadata = { title: "Recommendations" };
export default function Page() { return <RecommendationsDashboard />; }
