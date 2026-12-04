import { PackageSearch } from "lucide-react";
import { Suspense } from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pagination } from "@/components/ui/Pagination";
import { toCardProduct } from "@/lib/product-utils";
import type { Paginated, Product } from "@/types/api";
import { CatalogFilters } from "./CatalogFilters";
import { ProductGrid } from "./ProductGrid";

export function CatalogView({ result, error, basePath, query }: { result: Paginated<Product> | null; error: string | null; basePath: string; query: URLSearchParams }) {
  const hrefFor = (page: number) => {
    const q = new URLSearchParams(query);
    page > 1 ? q.set("page", String(page)) : q.delete("page");
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  return (
    <div className="space-y-6">
      <Suspense fallback={null}><CatalogFilters /></Suspense>
      {error || !result ? (
        <EmptyState icon={PackageSearch} heading="We couldn't load products" subtext="Please refresh the page or try again in a moment." />
      ) : result.data.length === 0 ? (
        <EmptyState icon={PackageSearch} heading="No products found" subtext="Try adjusting your filters." cta={{ label: "Clear filters", href: basePath }} />
      ) : (
        <>
          <p className="text-sm text-zinc-500">{result.total} product{result.total === 1 ? "" : "s"}</p>
          <ProductGrid products={result.data.map(toCardProduct)} />
          <Pagination page={result.page} totalPages={result.totalPages} hrefFor={hrefFor} />
        </>
      )}
    </div>
  );
}
