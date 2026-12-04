import type { Metadata } from "next";
import { SegmentsList } from "@/components/segments/SegmentsList";

export const metadata: Metadata = { title: "Segments" };
export default function Page() { return <SegmentsList />; }
