"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft, CalendarClock, Check, Eye, IndianRupee, Percent, ShoppingBag, ShoppingCart, Search, TrendingUp, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatCard } from "@/components/ui/StatCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { usePaged } from "@/hooks/usePaged";
import { getCustomer360, getJourney, getSessions, type Customer360, type JourneyItem, type SessionRow } from "@/lib/api/analytics";
import { unwrap } from "@/lib/api/client";
import { getCustomer } from "@/lib/api/customers";
import { formatDate, formatDateTime, formatINR, fullName, statusLabel, toNumber } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { CustomerDetail } from "@/types/api";

const Consent = ({ label, on }: { label: string; on: boolean }) => (
  <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold", on ? "bg-success/10 text-green-700" : "bg-zinc-100 text-zinc-500")}>
    {on ? <Check className="h-3 w-3" aria-hidden /> : <X className="h-3 w-3" aria-hidden />}{label}<span className="sr-only">{on ? " (opted in)" : " (not opted in)"}</span>
  </span>
);

// ── Journey ──────────────────────────────────────────────────────────────

function describe(i: JourneyItem) {
  if (i.kind === "order") return { icon: ShoppingBag, text: <>Order placed <Link href={`/orders/${i.id}`} className="font-semibold text-primary hover:underline">{i.orderNumber}</Link> — {formatINR(i.total)} <StatusBadge status={i.status} className="ml-1" /></> };
  const product = i.productName ?? i.productId ?? "a product";
  switch (i.type) {
    case "PRODUCT_VIEW": return { icon: Eye, text: <>Viewed <strong>{product}</strong></> };
    case "ADD_TO_CART": return { icon: ShoppingCart, text: <>Added <strong>{product}</strong> to cart</> };
    case "SEARCH": return { icon: Search, text: <>Searched {i.query ? <>for “<strong>{i.query}</strong>”</> : null}</> };
    default: return { icon: Eye, text: <>{statusLabel(i.type)} <span className="font-mono text-xs text-zinc-500">{i.pageUrl}</span></> };
  }
}

function Journey({ customerId }: { customerId: string }) {
  const [items, setItems] = useState<JourneyItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (before?: string) => {
    setLoading(true); setError(null);
    const r = await getJourney(customerId, before);
    if (r.error) setError(r.error.message);
    else { setItems((prev) => (before ? [...prev, ...r.data.items] : r.data.items)); setNext(r.data.nextBefore); }
    setLoading(false);
  }, [customerId]);
  useEffect(() => { void load(); }, [load]);

  if (loading && !items.length) return <div className="space-y-3">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>;
  if (error && !items.length) return <p role="alert" className="text-error">{error}</p>;
  if (!items.length) return <EmptyState icon={Eye} heading="No activity yet" subtext="Orders and tracked browsing events will appear here." />;
  return (
    <>
      <ol className="space-y-1">
        {items.map((i) => { const d = describe(i); return (
          <li key={`${i.kind}-${i.id}`} className="flex items-start gap-3 rounded-lg px-2 py-2 hover:bg-zinc-50">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><d.icon className="h-4 w-4" aria-hidden /></span>
            <span className="min-w-0 flex-1 text-sm">{d.text}</span>
            <time className="shrink-0 text-xs text-zinc-500" dateTime={i.at}>{formatDateTime(i.at)}</time>
          </li>
        ); })}
      </ol>
      {error && <p role="alert" className="mt-2 text-sm text-error">{error}</p>}
      {next && <div className="mt-4 text-center"><Button variant="outline" loading={loading} onClick={() => load(next)}>Load more</Button></div>}
    </>
  );
}

// ── Orders / Sessions tables ─────────────────────────────────────────────

type Order = CustomerDetail["recentOrders"][number];
const orderCols: ColumnDef<Order>[] = [
  { header: "Order", accessorKey: "orderNumber", cell: ({ row }) => <Link href={`/orders/${row.original.id}`} className="font-semibold text-primary hover:underline">{row.original.orderNumber}</Link> },
  { header: "Date", accessorKey: "createdAt", cell: ({ row }) => formatDate(row.original.createdAt) },
  { header: "Total", id: "total", accessorFn: (o) => toNumber(o.totalAmount), cell: ({ row }) => formatINR(row.original.totalAmount) },
  { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
];

const sessionCols: ColumnDef<SessionRow>[] = [
  { header: "Started", accessorKey: "startedAt", cell: ({ row }) => formatDateTime(row.original.startedAt) },
  { header: "Pages", accessorKey: "pageCount" },
  { header: "Device", accessorKey: "deviceType", cell: ({ row }) => row.original.deviceType ?? "—" },
  { header: "Source", id: "source", accessorFn: (s) => s.utmSource ?? "Direct" },
  { header: "Converted", accessorKey: "isConverted", cell: ({ row }) => (row.original.isConverted ? <StatusBadge status="ACTIVE" label="Yes" /> : <span className="text-zinc-400">—</span>) },
];

function SessionsTab({ id, data }: { id: string; data: Customer360 }) {
  const t = usePaged<SessionRow, Record<string, never>>(`c360-sessions-${id}`, (q) => getSessions({ page: q.page, limit: q.limit, customerId: id }), {}, 10);
  const s = data.sessions;
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        {[["Sessions", s.totalSessions], ["Avg. page depth", s.averagePageDepth], ["Conversion rate", `${s.conversionRate}%`], ["Devices", `${s.deviceBreakdown.mobile} mobile · ${s.deviceBreakdown.tablet} tablet · ${s.deviceBreakdown.desktop} desktop`]].map(([l, v]) => (
          <div key={l as string} className="card p-3"><p className="text-xs text-zinc-500">{l}</p><p className="font-display text-lg font-extrabold text-secondary">{v}</p></div>
        ))}
      </div>
      <DataTable columns={sessionCols} data={t.rows} loading={t.loading} error={t.error} getRowId={(r) => r.sessionId} pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }} emptyTitle="No sessions linked to this customer" />
    </>
  );
}

// ── page ─────────────────────────────────────────────────────────────────

export function Customer360View({ id }: { id: string }) {
  const { data: d, error, isLoading } = useSWR(["c360", id], () => unwrap(getCustomer360(id)), { revalidateOnFocus: false });
  const detail = useSWR(["customer", id], () => unwrap(getCustomer(id)), { revalidateOnFocus: false });

  if (isLoading) return <div className="space-y-4"><Skeleton className="h-24" /><div className="grid gap-4 sm:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-28" />)}</div><Skeleton className="h-72" /></div>;
  if (error || !d) return <p role="alert" className="text-error">{(error as Error | undefined)?.message ?? "Customer not found"}</p>;
  const { profile: p, stats, browsing } = d;
  const initials = `${p.firstName[0] ?? ""}${p.lastName[0] ?? ""}`.toUpperCase() || "?";

  return (
    <>
      <Link href={`/customers/${id}`} className="mb-3 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-primary"><ArrowLeft className="h-4 w-4" aria-hidden /> Customer details</Link>
      <PageHeader title="Customer 360" subtitle="Everything we know about this customer" />

      <section className="card mb-6 flex flex-wrap items-center gap-4 p-4">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-lg font-bold text-white" aria-hidden>{initials}</div>
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-bold text-secondary">{fullName(p) || p.email}</p>
          <p className="text-sm text-zinc-500">{p.email}{p.phone ? ` · ${p.phone}` : ""} · Joined {formatDate(p.createdAt)}</p>
        </div>
        <div className="flex flex-wrap gap-2"><Consent label="Marketing" on={p.marketingConsent} /><Consent label="WhatsApp" on={p.whatsappConsent} /></div>
      </section>

      <div className="mb-6 grid gap-4 sm:grid-cols-3 xl:grid-cols-6">
        <StatCard icon={IndianRupee} label="Lifetime value" value={formatINR(stats.lifetimeValue)} />
        <StatCard icon={ShoppingBag} label="Orders" value={stats.totalOrders} />
        <StatCard icon={TrendingUp} label="Avg order value" value={formatINR(stats.averageOrderValue)} />
        <StatCard icon={CalendarClock} label="Days since last order" value={stats.daysSinceLastOrder ?? "—"} />
        <StatCard icon={Eye} label="Total page views" value={browsing.totalPageViews} />
        <StatCard icon={Percent} label="Conversion rate" value={`${d.sessions.conversionRate}%`} />
      </div>

      <Tabs defaultValue="journey">
        <TabsList>
          <TabsTrigger value="journey">Journey</TabsTrigger><TabsTrigger value="orders">Orders</TabsTrigger><TabsTrigger value="products">Products</TabsTrigger>
          <TabsTrigger value="segments">Segments</TabsTrigger><TabsTrigger value="sessions">Sessions</TabsTrigger>
        </TabsList>
        <TabsContent value="journey" className="card p-4"><Journey customerId={id} /></TabsContent>
        <TabsContent value="orders">
          <DataTable columns={orderCols} data={(detail.data?.recentOrders ?? []).slice(0, 10)} loading={detail.isLoading} error={detail.error ? (detail.error as Error).message : null} getRowId={(o) => o.id} emptyTitle="No orders yet" />
        </TabsContent>
        <TabsContent value="products">
          <div className="grid gap-4 md:grid-cols-2">
            <section className="card p-4"><h2 className="mb-3 font-display font-bold text-secondary">Top purchased</h2>
              {d.topProducts.length === 0 ? <p className="text-sm text-zinc-500">No purchases yet.</p> : (
                <ul className="divide-y divide-zinc-100">{d.topProducts.map((t) => <li key={t.productId} className="flex items-center justify-between py-2 text-sm"><Link href={`/products/${t.productId}/edit`} className="font-medium text-secondary hover:text-primary">{t.name}</Link><span className="text-zinc-500">{t.timesOrdered}× · last {formatDate(t.lastOrderDate)}</span></li>)}</ul>
              )}</section>
            <section className="card p-4"><h2 className="mb-3 font-display font-bold text-secondary">Most viewed</h2>
              {browsing.mostViewedProducts.length === 0 ? <p className="text-sm text-zinc-500">No product views recorded.</p> : (
                <ul className="divide-y divide-zinc-100">{browsing.mostViewedProducts.map((m) => <li key={m.productId} className="flex items-center justify-between py-2 text-sm"><Link href={`/products/${m.productId}/edit`} className="font-medium text-secondary hover:text-primary">{m.name ?? m.productId}</Link><span className="text-zinc-500">{m.viewCount} views</span></li>)}</ul>
              )}</section>
          </div>
        </TabsContent>
        <TabsContent value="segments" className="card p-4">
          {d.segments.length === 0 ? <EmptyState icon={ShoppingBag} heading="Not in any segment" subtext="Segments are filled when a segment is evaluated." /> : (
            <ul className="divide-y divide-zinc-100">{d.segments.map((s) => <li key={s.id} className="flex items-center justify-between py-3 text-sm"><span><span className="font-semibold text-secondary">{s.name}</span> <span className="text-zinc-500">· joined {formatDate(s.joinedAt)}</span></span><Link href={`/segments/${s.id}`} className="text-primary hover:underline">View segment</Link></li>)}</ul>
          )}
        </TabsContent>
        <TabsContent value="sessions"><SessionsTab id={id} data={d} /></TabsContent>
      </Tabs>

      <section className="card mt-6 p-4">
        <h2 className="mb-1 font-display font-bold text-secondary">Identity</h2>
        <p className="mb-3 text-xs text-zinc-500">Anonymous IDs linked to this customer (only browsers where the visitor consented to analytics, linked at login, sign-up or checkout).</p>
        {d.identityLinks.length === 0 ? <p className="text-sm text-zinc-500">No anonymous IDs linked yet.</p> : (
          <table className="w-full text-sm"><thead className="text-left text-xs uppercase text-zinc-500"><tr><th className="py-2">Anonymous ID</th><th className="py-2">Linked</th><th className="py-2">Method</th></tr></thead>
            <tbody className="divide-y divide-zinc-100">{d.identityLinks.map((l) => <tr key={l.anonymousId}><td className="py-2 font-mono text-xs">{l.anonymousId}</td><td className="py-2">{formatDateTime(l.linkedAt)}</td><td className="py-2">{statusLabel(l.linkMethod)}</td></tr>)}</tbody></table>
        )}
      </section>
    </>
  );
}
