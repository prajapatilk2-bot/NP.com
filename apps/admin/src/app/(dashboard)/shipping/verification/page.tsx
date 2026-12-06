import type { Metadata } from "next";
import { VerificationQueue } from "@/components/shipping/VerificationQueue";

export const metadata: Metadata = { title: "Shipment verification" };
export default function Page() { return <VerificationQueue />; }
