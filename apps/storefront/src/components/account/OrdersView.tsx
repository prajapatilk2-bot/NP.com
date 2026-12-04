"use client";

import Link from "next/link";
import { PackageOpen } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pagination } from "@/components/ui/Pagination";
import { Skeleton } from "@/components/ui/Skeleton";
import { getOrders } from "@/lib/api/orders";
import { formatDate, formatINR } from "@/lib/format";
import type { Paginated, Order } from "@/types/api";
import { OrderStatusBadge } from "./OrderStatusBadge";

export function OrdersView({ page }: { page: number }) {
  const [res, setRes] = useState<Paginated<Order> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await getOrders(page, 10);
    if (r.error) setError(r.error.message); else setRes(r.data);
  }, [page]);
  useEffect(() => { void load(); }, [load]);
  return (
    <div>
      <h1 className="mb-6 font-display text-2xl font-extrabold text-secondary">Your orders</h1>
      {error ? <EmptyState icon={PackageOpen} heading="Couldn't load orders" subtext="Please try again shortly." />
        : !res ? <Skeleton className="h-40 w-full rounded-xl" />
        : res.data.length === 0 ? <EmptyState icon={PackageOpen} heading="No orders yet" cta={{ label: "Shop now", href: "/products" }} />
        : <>
          <ul className="space-y-3">{res.data.map((o) => (
            <li key={o.id}><Link href={`/account/orders/${o.orderNumber}`} className="card flex flex-wrap items-center justify-between gap-3 p-4 hover:shadow-md"><div><p className="font-semibold text-secondary">{o.orderNumber}</p><p className="text-xs text-zinc-500">{formatDate(o.createdAt)} · {o.items.length} item{o.items.length === 1 ? "" : "s"}</p></div><div className="text-right"><p className="font-bold">{formatINR(o.totalAmount)}</p><OrderStatusBadge status={o.status} /></div></Link></li>
          ))}</ul>
          <Pagination page={res.page} totalPages={res.totalPages} hrefFor={(p) => `/account/orders?page=${p}`} />
        </>}
    </div>
  );
}
