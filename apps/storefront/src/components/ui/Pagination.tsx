import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";

interface PaginationProps {
  page: number;
  totalPages: number;
  /** Builds the href for a page number, keeping the other query params. */
  hrefFor: (page: number) => string;
}

function pageList(page: number, total: number): (number | "…")[] {
  const set = new Set([1, total, page, page - 1, page + 1]);
  const nums = [...set].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  nums.forEach((n, i) => {
    const prev = nums[i - 1];
    if (prev !== undefined && n - prev > 1) out.push("…");
    out.push(n);
  });
  return out;
}

export function Pagination({ page, totalPages, hrefFor }: PaginationProps) {
  if (totalPages <= 1) return null;
  const base = "inline-flex h-10 min-w-10 items-center justify-center rounded-xl border px-3 text-sm font-medium";
  return (
    <nav aria-label="Pagination" className="mt-10 flex flex-wrap items-center justify-center gap-2">
      {page > 1 ? <Link href={hrefFor(page - 1)} rel="prev" className={cn(base, "border-zinc-300 hover:border-primary")}><ChevronLeft className="h-4 w-4" /> Prev</Link> : <span className={cn(base, "border-zinc-200 text-zinc-300")}><ChevronLeft className="h-4 w-4" /> Prev</span>}
      {pageList(page, totalPages).map((p, i) =>
        p === "…" ? <span key={`gap-${i}`} className="px-1 text-zinc-400">…</span> : (
          <Link key={p} href={hrefFor(p)} aria-current={p === page ? "page" : undefined} className={cn(base, p === page ? "border-primary bg-primary text-white" : "border-zinc-300 hover:border-primary")}>{p}</Link>
        ),
      )}
      {page < totalPages ? <Link href={hrefFor(page + 1)} rel="next" className={cn(base, "border-zinc-300 hover:border-primary")}>Next <ChevronRight className="h-4 w-4" /></Link> : <span className={cn(base, "border-zinc-200 text-zinc-300")}>Next <ChevronRight className="h-4 w-4" /></span>}
    </nav>
  );
}
