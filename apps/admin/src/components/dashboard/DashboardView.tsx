"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { format, startOfDay, subDays } from "date-fns";
import { Activity, AlertTriangle, IndianRupee, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { getAnalyticsSummary } from "@/lib/api/analytics";
import { unwrap } from "@/lib/api/client";
import { getLowStock } from "@/lib/api/inventory";
import { listOrders } from "@/lib/api/orders";
import { formatDate, formatINR } from "@/lib/format";
import type { OrderListRow, OrderStatus } from "@/types/api";

const REFRESH = { refreshInterval: 30_000, revalidateOnFocus: false };
const PIE_COLORS: Record<string, string> = { PENDING: "#F59E0B", CONFIRMED: "#00D4AA", SHIPPED: "#3B82F6", DELIVERED: "#22C55E" };

/** Last 14 days of orders (≤300 rows) — grouped client-side as specified. */
async function recentOrders(): Promise<OrderListRow[]> {
  const dateFrom = startOfDay(subDays(new Date(), 13)).toISOString();
  const all: OrderListRow[] = [];
  for (let page = 1; page <= 3; page++) {
    const r = await listOrders({ page, limit: 100, dateFrom });
    if (r.error) throw new Error(r.error.message);
    all.push(...r.data.data);
    if (page >= r.data.totalPages) break;
  }
  return all;
}

const columns: ColumnDef<OrderListRow>[] = [
  { header: "Order", accessorKey: "orderNumber", cell: ({ row }) => <Link href={`/orders/${row.original.id}`} className="font-semibold text-primary hover:underline">{row.original.orderNumber}</Link> },
  { header: "Customer", id: "customer", cell: ({ row }) => row.original.customer?.email ?? row.original.guestEmail ?? "Guest" },
  { header: "Total", accessorKey: "totalAmount", cell: ({ row }) => formatINR(row.original.totalAmount) },
  { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
  { header: "Date", accessorKey: "createdAt", cell: ({ row }) => formatDate(row.original.createdAt) },
  { header: "", id: "view", enableSorting: false, cell: ({ row }) => <Link href={`/orders/${row.original.id}`} className="text-sm font-semibold text-primary hover:underline">View</Link> },
];

export function DashboardView() {
  const summary = useSWR("dash-summary", () => unwrap(getAnalyticsSummary()), REFRESH);
  const low = useSWR("dash-low", () => unwrap(getLowStock({ limit: 8 })), REFRESH);
  const orders = useSWR("dash-orders14", recentOrders, REFRESH);
  const latest = useSWR("dash-latest", () => unwrap(listOrders({ limit: 5 })), REFRESH);

  const days = Array.from({ length: 14 }, (_, i) => format(subDays(new Date(), 13 - i), "yyyy-MM-dd"));
  const perDay = days.map((d) => ({ day: format(new Date(`${d}T00:00:00`), "dd MMM"), orders: (orders.data ?? []).filter((o) => format(new Date(o.createdAt), "yyyy-MM-dd") === d).length }));
  const statuses: OrderStatus[] = ["PENDING", "CONFIRMED", "SHIPPED", "DELIVERED"];
  const pie = statuses.map((s) => ({ name: s, value: (orders.data ?? []).filter((o) => o.status === s).length })).filter((p) => p.value > 0);

  return (
    <>
      <PageHeader title="Dashboard" subtitle="Live overview — refreshes every 30 seconds" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={IndianRupee} label="Revenue Today" value={formatINR(summary.data?.revenueToday)} loading={summary.isLoading} spark={perDay.map((d) => d.orders)} />
        <StatCard icon={ShoppingCart} label="Orders Today" value={summary.data?.ordersToday ?? 0} loading={summary.isLoading} />
        <StatCard icon={Activity} label="Active Visitors (30 min)" value={summary.data?.activeVisitorsLast30min ?? 0} loading={summary.isLoading} />
        <StatCard icon={AlertTriangle} label="Low Stock Alerts" value={low.data?.total ?? 0} loading={low.isLoading} />
      </div>
      {summary.error && <p role="alert" className="mt-3 text-sm text-error">Couldn&apos;t load today&apos;s stats: {(summary.error as Error).message}</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <section className="card p-4 lg:col-span-3" aria-label="Orders over the last 14 days">
          <h2 className="mb-3 font-display font-bold text-secondary">Orders — last 14 days</h2>
          <div className="h-64">
            {orders.isLoading ? <div className="h-full animate-pulse rounded-lg bg-zinc-100" /> : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={perDay}><CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" /><XAxis dataKey="day" tick={{ fontSize: 11 }} interval={1} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={28} /><Tooltip /><Line type="monotone" dataKey="orders" stroke="#FF6B00" strokeWidth={2} dot={false} /></LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
        <section className="card p-4 lg:col-span-2" aria-label="Order status breakdown">
          <h2 className="mb-3 font-display font-bold text-secondary">Order status</h2>
          <div className="h-64">
            {orders.isLoading ? <div className="h-full animate-pulse rounded-lg bg-zinc-100" /> : pie.length === 0 ? <EmptyState icon={ShoppingCart} heading="No orders yet" /> : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart><Pie data={pie} dataKey="value" nameKey="name" innerRadius={45} outerRadius={80}>{pie.map((p) => <Cell key={p.name} fill={PIE_COLORS[p.name]} />)}</Pie><Tooltip /><Legend /></PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <section className="lg:col-span-3">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-display font-bold text-secondary">Recent orders</h2><Button asChild variant="ghost" size="sm"><Link href="/orders">View all</Link></Button></div>
          <DataTable columns={columns} data={latest.data?.data ?? []} loading={latest.isLoading} error={latest.error ? (latest.error as Error).message : null} skeletonRows={5} emptyTitle="No orders yet" />
        </section>
        <section className="card p-4 lg:col-span-2">
          <h2 className="mb-3 font-display font-bold text-secondary">Low stock variants</h2>
          {low.isLoading ? <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded bg-zinc-100" />)}</div>
            : low.error ? <p className="text-sm text-error">{(low.error as Error).message}</p>
            : (low.data?.data ?? []).length === 0 ? <EmptyState icon={AlertTriangle} heading="All stocked up" subtext="No variants are below their threshold." />
            : <ul className="divide-y divide-zinc-100">{low.data!.data.map((v) => <li key={v.variantId} className="flex items-center justify-between gap-2 py-2 text-sm"><div className="min-w-0"><p className="truncate font-medium text-secondary">{v.productName}</p><p className="truncate text-xs text-zinc-500">{v.variantName} · {v.sku}</p></div><span className="shrink-0 rounded-full bg-error/10 px-2 py-0.5 text-xs font-semibold text-red-700">{v.available} / {v.lowStockThreshold}</span></li>)}</ul>}
        </section>
      </div>
    </>
  );
}
