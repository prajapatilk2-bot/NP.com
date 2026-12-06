import type { Metadata } from "next";
import { ProvidersView } from "@/components/shipping/ProvidersView";

export const metadata: Metadata = { title: "Shipping providers" };
export default function Page() { return <ProvidersView />; }
