import type { Metadata } from "next";
import { Suspense } from "react";
import { SearchView } from "@/components/product/SearchView";

export const metadata: Metadata = { title: "Search", robots: { index: false, follow: true } };

export default function SearchPage() {
  return <Suspense fallback={null}><SearchView /></Suspense>;
}
