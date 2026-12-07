"use client";

import { PromoListView } from "@/components/promotions/PromoListView";
import { formatINR } from "@/lib/format";
import type { Bundle } from "@/lib/api/promotions";

export default function Page() {
  return <PromoListView<Bundle> kind="bundles" title="Bundles" singular="Bundle" subtitle="Fixed groups of items sold together at one price." deleteNote={<>Deleting is permanent for bundles; carts that hold it drop it.</>}
    extra={[{ header: "Items", id: "items", cell: ({ row }) => row.original.items.length },
    { header: "Price", id: "price", cell: ({ row }) => <span>{formatINR(row.original.bundlePrice)} <span className="text-xs text-zinc-400 line-through">{formatINR(row.original.mrpTotal)}</span> <span className="text-xs font-semibold text-green-700">{row.original.savingsPercent}% off</span></span> }]} />;
}
