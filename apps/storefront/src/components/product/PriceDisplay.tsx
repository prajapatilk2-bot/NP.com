import { Badge } from "@/components/ui/Badge";
import { useFlashPrice } from "@/context/FlashSaleContext";
import { cn } from "@/lib/cn";
import { formatINR, percentOff } from "@/lib/format";

interface PriceDisplayProps {
  price: number | string | null;
  comparePrice?: number | string | null;
  from?: boolean;
  /** Pass to show a running flash-sale price (strike-through original + SALE badge). */
  productId?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZES = { sm: "text-base", md: "text-lg", lg: "text-3xl" } as const;

export function PriceDisplay({ price, comparePrice, from, size = "md", className, productId }: PriceDisplayProps) {
  const flash = useFlashPrice(productId, price);
  if (price === null) return null;
  if (flash) {
    return (
      <div className={cn("flex flex-wrap items-baseline gap-x-2 gap-y-1", className)}>
        {from && <span className="text-xs font-medium text-zinc-500">From</span>}
        <span className={cn("font-bold text-error", SIZES[size])}>{formatINR(flash.salePrice)}</span>
        <span className={cn("text-zinc-400 line-through", size === "lg" ? "text-lg" : "text-sm")}>{formatINR(price)}</span>
        <Badge variant="sale">SALE</Badge>
      </div>
    );
  }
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
