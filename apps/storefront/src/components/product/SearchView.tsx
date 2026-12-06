"use client";

import { AdSlot } from "@/components/ads/AdSlot";
import { SearchX } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pagination } from "@/components/ui/Pagination";
import { track } from "@/lib/analytics";
import { search } from "@/lib/api/products";
import { toCardProduct } from "@/lib/product-utils";
import type { Paginated, Product } from "@/types/api";
import { ProductGrid, ProductGridSkeleton } from "./ProductGrid";

export function SearchView() {
  const sp = useSearchParams();
  const q = (sp.get("q") ?? "").trim();
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const [res, setRes] = useState<Paginated<Product> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!q) { setRes(null); return; }
    const ctl = new AbortController();
    setLoading(true);
    setError(null);
    search(q, page, ctl.signal).then((r) => {
      if (ctl.signal.aborted) return;
      setLoading(false);
      if (r.error) setError(r.error.message); else { setRes(r.data); track("SEARCH", { query: q, resultCount: r.data.total }); }
    });
    return () => ctl.abort();
  }, [q, page]);

  const hrefFor = (p: number) => `/search?q=${encodeURIComponent(q)}${p > 1 ? `&page=${p}` : ""}`;
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <h1 className="mb-6 font-display text-3xl font-extrabold text-secondary">{q ? <>Results for “{q}”</> : "Search"}</h1>
      <AdSlot placement="search" maxAds={1} className="mb-6" />
      {!q ? <EmptyState icon={SearchX} heading="What are you looking for?" subtext="Use the search box above to find products." />
        : loading ? <ProductGridSkeleton count={8} />
        : error ? <EmptyState icon={SearchX} heading="Search is unavailable" subtext="Please try again in a moment." />
        : !res || res.data.length === 0 ? <EmptyState icon={SearchX} heading="No results" subtext={`We couldn't find anything for “${q}”.`} cta={{ label: "Browse all products", href: "/products" }} />
        : <><ProductGrid products={res.data.map(toCardProduct)} /><Pagination page={res.page} totalPages={res.totalPages} hrefFor={hrefFor} /></>}
    </div>
  );
}
