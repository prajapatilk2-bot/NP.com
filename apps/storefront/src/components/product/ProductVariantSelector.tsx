"use client";

import { cn } from "@/lib/cn";
import type { ProductVariant } from "@/types/api";

interface Props {
  variants: ProductVariant[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** Variant buttons (size / flavour). Out-of-stock variants stay visible but are greyed out and not selectable. */
export function ProductVariantSelector({ variants, selectedId, onSelect }: Props) {
  if (variants.length <= 1) return null;
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-secondary">Choose option</legend>
      <div className="flex flex-wrap gap-2">
        {variants.map((v) => {
          const selected = v.id === selectedId;
          return (
            <button
              key={v.id}
              type="button"
              disabled={!v.inStock}
              aria-pressed={selected}
              onClick={() => onSelect(v.id)}
              className={cn(
                "rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                selected ? "border-primary bg-primary/5 text-primary" : "border-zinc-300 text-secondary hover:border-secondary",
                !v.inStock && "cursor-not-allowed border-zinc-200 bg-zinc-50 text-zinc-400 line-through hover:border-zinc-200",
              )}
            >
              {v.name}
              {!v.inStock && <span className="sr-only"> (out of stock)</span>}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
