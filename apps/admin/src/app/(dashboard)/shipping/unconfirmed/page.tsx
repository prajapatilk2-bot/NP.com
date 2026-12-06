import type { Metadata } from "next";
import { UnconfirmedQueue } from "@/components/shipping/UnconfirmedQueue";

export const metadata: Metadata = { title: "Unconfirmed COD" };
export default function Page() { return <UnconfirmedQueue />; }
