"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { SORT_OPTIONS } from "@/lib/catalog";
import { track } from "@/lib/analytics";

/** Sort + price range, stored in the URL so every state is shareable and server-rendered. */
export function CatalogFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const [min, setMin] = useState(sp.get("minPrice") ?? "");
  const [max, setMax] = useState(sp.get("maxPrice") ?? "");

  const push = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(changes)) (v ? next.set(k, v) : next.delete(k));
    next.delete("page");
    track("FILTER_APPLIED", { filters: changes });
    start(() => router.push(`${pathname}?${next.toString()}`));
  };
  const apply = (e: FormEvent) => { e.preventDefault(); push({ minPrice: min || null, maxPrice: max || null }); };

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end" aria-busy={pending}>
      <form onSubmit={apply} className="flex items-end gap-2">
        <label className="text-xs font-medium text-zinc-500">Min ₹<input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))} className="mt-1 block h-10 w-24 rounded-xl border border-zinc-300 px-3 text-sm text-secondary" /></label>
        <label className="text-xs font-medium text-zinc-500">Max ₹<input inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ""))} className="mt-1 block h-10 w-24 rounded-xl border border-zinc-300 px-3 text-sm text-secondary" /></label>
        <Button type="submit" variant="outline" size="md" loading={pending}>Apply</Button>
      </form>
      <label className="text-xs font-medium text-zinc-500 sm:ml-auto">Sort by
        <select value={sp.get("sort") ?? "newest"} onChange={(e) => push({ sort: e.target.value === "newest" ? null : e.target.value })} className="mt-1 block h-10 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm text-secondary sm:w-52">
          {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
    </div>
  );
}
