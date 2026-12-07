import type { Metadata } from "next";
import { BundleForm } from "@/components/promotions/forms";

export const metadata: Metadata = { title: "New bundle" };
export default function Page() { return <BundleForm />; }
