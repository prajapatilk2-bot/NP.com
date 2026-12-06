import type { Metadata } from "next";
import { BlogListView } from "@/components/marketing/BlogListView";

export const metadata: Metadata = { title: "Blog" };
export default function Page() { return <BlogListView />; }
