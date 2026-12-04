"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Activity, Eye, IndianRupee, ShoppingCart } from "lucide-react";
import Link from "next/link";
import useSWR from "swr";
import { DataTable } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { usePaged } from "@/hooks/usePaged";
import { getAnalyticsEvents, getAnalyticsSummary } from "@/lib/api/analytics";
import { unwrap } from "@/lib/api/client";
import { formatDateTime, formatINR, statusLabel } from "@/lib/format";
import { EVENT_TYPES, type VisitorEvent } from "@/types/api";

const columns: ColumnDef<VisitorEvent>[] = [
  { header: "Event", accessorKey: "eventType", cell: ({ row }) => <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-semibold text-zinc-700">{statusLabel(row.original.eventType)}</span> },
  { header: "Page", accessorKey: "pageUrl", cell: ({ row }) => <span className="block max-w-xs truncate font-mono text-xs" title={row.original.pageUrl}>{row.original.pageUrl}</span> },
  { header: "Visitor", accessorKey: "anonymousId", cell: ({ row }) => <span className="font-mono text-xs" title={row.original.anonymousId}>{row.original.anonymousId.slice(0, 8)}…</span> },
  { header: "Customer", id: "customer", enableSorting: false, cell: ({ row }) => (row.original.customerId ? <Link href={`/customers/${row.original.customerId}`} className="text-primary hover:underline">View</Link> : "—") },
  { header: "Time", accessorKey: "createdAt", cell: ({ row }) => formatDateTime(row.original.createdAt) },
];

export function AnalyticsView() {
  const s = useSWR("analytics-summary", () => unwrap(getAnalyticsSummary()), { refreshInterval: 30_000, revalidateOnFocus: false });
  const t = usePaged<VisitorEvent, { eventType: string }>("analytics-events", (q) => getAnalyticsEvents({ page: q.page, limit: 50, eventType: q.eventType || undefined }), { eventType: "" }, 50);
  return (
    <>
      <PageHeader title="Analytics" subtitle="Event capture summary (Phase 1)" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Eye} label="Page views today" value={s.data?.pageViewsToday ?? 0} loading={s.isLoading} />
        <StatCard icon={ShoppingCart} label="Orders today" value={s.data?.ordersToday ?? 0} loading={s.isLoading} />
        <StatCard icon={IndianRupee} label="Revenue today" value={formatINR(s.data?.revenueToday)} loading={s.isLoading} />
        <StatCard icon={Activity} label="Active visitors (30 min)" value={s.data?.activeVisitorsLast30min ?? 0} loading={s.isLoading} />
      </div>
      {s.error && <p role="alert" className="mt-3 text-sm text-error">{(s.error as Error).message}</p>}
      <section className="card mt-6 p-4"><h2 className="mb-3 font-display font-bold text-secondary">Top products — last 7 days</h2>
        {s.isLoading ? <div className="h-24 animate-pulse rounded bg-zinc-100" /> : (s.data?.topProducts ?? []).length === 0 ? <p className="text-sm text-zinc-500">No product events yet.</p> : (
          <table className="w-full text-sm"><thead className="text-left text-xs uppercase text-zinc-500"><tr><th className="py-2">Product</th><th className="py-2 text-right">Events</th></tr></thead><tbody className="divide-y divide-zinc-100">{s.data!.topProducts.map((p, i) => <tr key={p.productId ?? i}><td className="py-2">{p.productId ? <Link href={`/products/${p.productId}/edit`} className="font-medium text-secondary hover:text-primary">{p.name ?? p.productId}</Link> : "—"}</td><td className="py-2 text-right font-semibold">{p.events}</td></tr>)}</tbody></table>
        )}</section>
      <h2 className="mb-2 mt-6 font-display font-bold text-secondary">Recent events</h2>
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(e) => e.id} pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }} emptyTitle="No events captured yet"
        toolbar={<Select aria-label="Event type" value={t.filters.eventType} onChange={(e) => t.setFilter("eventType", e.target.value)} className="w-56"><option value="">All event types</option>{EVENT_TYPES.map((e) => <option key={e} value={e}>{statusLabel(e)}</option>)}</Select>} />
    </>
  );
}
