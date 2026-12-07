"use client";

import { PromoListView } from "@/components/promotions/PromoListView";
import { formatINR } from "@/lib/format";
import type { Bogo } from "@/lib/api/promotions";

export default function Page() {
  return <PromoListView<Bogo> kind="bogo" title="BOGO" singular="BOGO offer" subtitle="Buy X, get Y free or discounted." 
    extra={[{ header: "Offer", id: "offer", cell: ({ row }) => `Buy ${row.original.buyQuantity}, get ${row.original.getQuantity} ${row.original.getDiscountType === "PERCENTAGE" && Number(row.original.getDiscountValue) === 100 ? "free" : row.original.getDiscountType === "PERCENTAGE" ? `${Number(row.original.getDiscountValue)}% off` : `${formatINR(row.original.getDiscountValue)} off`}` }]} />;
}
