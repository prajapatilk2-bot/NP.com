import type { Metadata } from "next";
import { RtoQueue } from "@/components/shipping/RtoQueue";

export const metadata: Metadata = { title: "RTO queue" };
export default function Page() { return <RtoQueue />; }
