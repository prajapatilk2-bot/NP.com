import type { Metadata } from "next";
import { BlogEditor } from "@/components/marketing/BlogEditor";

export const metadata: Metadata = { title: "Edit post" };
export default function Page({ params }: { params: { id: string } }) { return <BlogEditor id={params.id} />; }
