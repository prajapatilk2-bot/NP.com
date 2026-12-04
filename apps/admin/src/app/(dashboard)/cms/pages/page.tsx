import type { Metadata } from "next";
import { PagesList } from "@/components/cms/PagesList";

export const metadata: Metadata = { title: "CMS Pages" };
export default function Page() { return <PagesList />; }
