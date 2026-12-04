import type { Metadata } from "next";
import { PageForm } from "@/components/cms/PageForm";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "New Page" };
export default function Page() { return <><PageHeader title="Add page" /><PageForm /></>; }
