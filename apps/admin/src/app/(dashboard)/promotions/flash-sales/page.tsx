"use client";

import { PromoListView } from "@/components/promotions/PromoListView";
import { formatINR } from "@/lib/format";
import type { FlashSale } from "@/lib/api/promotions";

export default function Page() {
  return <PromoListView<FlashSale> kind="flash-sales" title="Flash Sales" singular="Flash sale" subtitle="Time-limited discounts on products or categories." 
    extra={[{ header: "Discount", id: "discount", cell: ({ row }) => (row.original.discountType === "PERCENTAGE" ? `${Number(row.original.discountValue)}% off` : `${formatINR(row.original.discountValue)} off`) },
    { header: "Applies to", id: "scope", cell: ({ row }) => (row.original.productIds.length || row.original.categoryIds.length ? `${row.original.productIds.length} products, ${row.original.categoryIds.length} categories` : "Whole catalogue") }]} />;
}
