import { Badge } from "@/components/ui/Badge";
import { statusLabel } from "@/lib/format";

export function OrderStatusBadge({ status }: { status: string }) {
  const variant = status === "DELIVERED" ? "featured" : status === "CANCELLED" || status === "REFUNDED" ? "out-of-stock" : "neutral";
  return <Badge variant={variant}>{statusLabel(status)}</Badge>;
}
