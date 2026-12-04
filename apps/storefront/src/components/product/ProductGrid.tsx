import { Skeleton } from "@/components/ui/Skeleton";
import type { CardProduct } from "@/lib/product-utils";
import { ProductCard } from "./ProductCard";

export function ProductGrid({ products, priorityCount = 4 }: { products: CardProduct[]; priorityCount?: number }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
      {products.map((p, i) => (
        <li key={p.id}><ProductCard product={p} priority={i < priorityCount} /></li>
      ))}
    </ul>
  );
}

export function ProductGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4" aria-busy>
      {Array.from({ length: count }, (_, i) => <Skeleton key={i} variant="card" />)}
    </div>
  );
}
