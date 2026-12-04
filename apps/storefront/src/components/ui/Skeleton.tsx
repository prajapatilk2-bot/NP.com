import { cn } from "@/lib/cn";

type Variant = "text" | "image" | "card";

export function Skeleton({ className, variant = "text" }: { className?: string; variant?: Variant }) {
  if (variant === "card") {
    return (
      <div className={cn("card overflow-hidden", className)} aria-hidden>
        <div className="aspect-square animate-pulse bg-zinc-100" />
        <div className="space-y-2 p-4">
          <div className="h-4 w-3/4 animate-pulse rounded bg-zinc-100" />
          <div className="h-4 w-1/3 animate-pulse rounded bg-zinc-100" />
          <div className="h-10 w-full animate-pulse rounded-xl bg-zinc-100" />
        </div>
      </div>
    );
  }
  return <div aria-hidden className={cn("animate-pulse bg-zinc-100", variant === "image" ? "aspect-square rounded-2xl" : "h-4 rounded", className)} />;
}
