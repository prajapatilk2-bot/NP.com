import type { Metadata } from "next";
import { BlogEditor } from "@/components/marketing/BlogEditor";

export const metadata: Metadata = { title: "New post" };
export default function Page() { return <BlogEditor />; }
