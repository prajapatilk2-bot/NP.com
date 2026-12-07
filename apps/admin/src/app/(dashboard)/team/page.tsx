import { Suspense } from "react";
import type { Metadata } from "next";
import { TeamView } from "@/components/team/TeamView";

export const metadata: Metadata = { title: "Team" };
export default function Page() {
  return <Suspense fallback={null}><TeamView /></Suspense>;
}
