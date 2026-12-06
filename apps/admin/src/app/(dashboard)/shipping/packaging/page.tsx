import type { Metadata } from "next";
import { PackagingView } from "@/components/shipping/PackagingView";

export const metadata: Metadata = { title: "Packaging" };
export default function Page() { return <PackagingView />; }
