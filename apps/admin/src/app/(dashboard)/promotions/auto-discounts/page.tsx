"use client";

import { PromoListView } from "@/components/promotions/PromoListView";
import { formatINR } from "@/lib/format";
import type { AutoDiscount } from "@/lib/api/promotions";

export default function Page() {
  return <PromoListView<AutoDiscount> kind="auto-discounts" title="Auto-Discounts" singular="Auto-discount" subtitle="Rules that discount the cart automatically when conditions match." 
    extra={[{ header: "Rule", id: "rule", cell: ({ row }) => <span>{row.original.discountType === "PERCENTAGE" ? `${Number(row.original.discountValue)}%` : formatINR(row.original.discountValue)} · {row.original.stackingMode.toLowerCase()} · {row.original.conditions.length} condition(s)</span> },
    { header: "Priority", id: "priority", cell: ({ row }) => row.original.priority }]} />;
}
