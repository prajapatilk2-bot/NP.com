import type { Metadata } from "next";
import { NdrQueue } from "@/components/shipping/NdrQueue";

export const metadata: Metadata = { title: "NDR queue" };
export default function Page() { return <NdrQueue />; }
