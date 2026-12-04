import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";
import { formatINR, percentOff } from "@/lib/format";

interface PriceDisplayProps {
  price: number | string | null;
  comparePrice?: number | string | null;
  from?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZES = { sm: "text-base", md: "text-lg", lg: "text-3xl" } as const;

export function PriceDisplay({ price, comparePrice, from, size = "md", className }: PriceDisplayProps) {
  if (price === null) return null;
  const off = percentOff(price, comparePrice);
  return (
    <div className={cn("flex flex-wrap items-baseline gap-x-2 gap-y-1", className)}>
      {from && <span className="text-xs font-medium text-zinc-500">From</span>}
      <span className={cn("font-bold text-secondary", SIZES[size])}>{formatINR(price)}</span>
      {off > 0 && comparePrice != null && (
        <>
          <span className={cn("text-zinc-400 line-through", size === "lg" ? "text-lg" : "text-sm")}>{formatINR(comparePrice)}</span>
          <Badge variant="sale">{off}% OFF</Badge>
        </>
      )}
    </div>
  );
}
