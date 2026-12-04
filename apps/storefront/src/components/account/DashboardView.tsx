"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/context/AuthContext";
import { getOrders } from "@/lib/api/orders";
import { formatDate, formatINR } from "@/lib/format";
import type { Order } from "@/types/api";
import { OrderStatusBadge } from "./OrderStatusBadge";

export function DashboardView() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { getOrders(1, 3).then((r) => (r.data ? setOrders(r.data.data) : setFailed(true))); }, []);
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-extrabold text-secondary">Hi, {user?.firstName}</h1>
      <p className="text-sm text-zinc-600">{user?.email}</p>
      <section>
        <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-lg font-bold">Recent orders</h2><Link href="/account/orders" className="text-sm font-semibold text-primary">View all</Link></div>
        {failed ? <p className="text-sm text-zinc-500">We couldn&apos;t load your orders right now.</p> : !orders ? <Skeleton className="h-24 w-full rounded-xl" /> : orders.length === 0 ? (
          <div className="card p-6 text-center"><p className="text-zinc-600">No orders yet.</p><Button asChild className="mt-4"><Link href="/products">Start shopping</Link></Button></div>
        ) : (
          <ul className="space-y-3">{orders.map((o) => (
            <li key={o.id}><Link href={`/account/orders/${o.orderNumber}`} className="card flex items-center justify-between gap-3 p-4 hover:shadow-md"><div><p className="font-semibold text-secondary">{o.orderNumber}</p><p className="text-xs text-zinc-500">{formatDate(o.createdAt)}</p></div><div className="text-right"><p className="font-bold">{formatINR(o.totalAmount)}</p><OrderStatusBadge status={o.status} /></div></Link></li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}
