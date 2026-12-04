import type { Metadata } from "next";
import { SegmentDetail } from "@/components/segments/SegmentDetail";

export const metadata: Metadata = { title: "Segment" };
export default function Page({ params }: { params: { id: string } }) { return <SegmentDetail id={params.id} />; }
