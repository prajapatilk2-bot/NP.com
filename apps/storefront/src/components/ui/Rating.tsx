import { Star } from "lucide-react";
import { cn } from "@/lib/cn";

/** Read-only star display. */
export function Rating({ value = 0, count, className }: { value?: number; count?: number; className?: string }) {
  return (
    <div className={cn("flex items-center gap-1.5", className)} role="img" aria-label={`Rated ${value} out of 5`}>
      <div className="flex">
        {[1, 2, 3, 4, 5].map((n) => (
          <Star key={n} className={cn("h-4 w-4", n <= Math.round(value) ? "fill-warning text-warning" : "text-zinc-300")} aria-hidden />
        ))}
      </div>
      {count !== undefined && <span className="text-sm text-zinc-500">{count === 0 ? "Be the first to review" : `(${count})`}</span>}
    </div>
  );
}
