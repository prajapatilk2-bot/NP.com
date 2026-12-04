import type { Metadata } from "next";
import { BannersView } from "@/components/cms/BannersView";

export const metadata: Metadata = { title: "Banners" };
export default function Page() { return <BannersView />; }
