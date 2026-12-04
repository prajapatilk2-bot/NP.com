import type { Metadata } from "next";
import { CreativesList } from "@/components/advertising/CreativesList";

export const metadata: Metadata = { title: "Ad Library" };
export default function Page() { return <CreativesList />; }
