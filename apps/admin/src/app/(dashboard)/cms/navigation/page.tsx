import type { Metadata } from "next";
import { NavigationView } from "@/components/cms/NavigationView";

export const metadata: Metadata = { title: "Navigation" };
export default function Page() { return <NavigationView />; }
