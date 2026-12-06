"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { IndianRupee, Percent, ShoppingCart, TrendingUp, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import useSWR from "swr";
import { DataTable } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatCard } from "@/components/ui/StatCard";
import { TrafficSources } from "@/components/marketing/TrafficSources";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { usePaged } from "@/hooks/usePaged";
import { getAnalyticsEvents, getCohorts, getFunnel, getOverview, getRevenue, getTopProducts, getTrafficSources, type CohortRow, type Funnel, type Period, type RevenuePoint, type TopProduct, type TrafficSource } from "@/lib/api/analytics";
import { unwrap } from "@/lib/api/client";
import { formatDateTime, formatINR, statusLabel, toNumber } from "@/lib/format";
import { EVENT_TYPES, type VisitorEvent } from "@/types/api";

const ORANGE = "#FF6B00";
const PIE = ["#FF6B00", "#1A1A2E", "#F59E0B", "#3B82F6", "#10B981", "#8B5CF6", "#EC4899", "#71717A"];

const Panel = ({ title, children }: { title?: string; children: ReactNode }) => <section className="card p-4">{title && <h2 className="mb-3 font-display font-bold text-secondary">{title}</h2>}{children}</section>;
const ErrorLine = ({ e }: { e: unknown }) => (e ? <p role="alert" className="mb-3 text-sm text-error">{(e as Error).message}</p> : null);
const ChartSkeleton = () => <Skeleton className="h-64" />;
const Empty = ({ text }: { text: string }) => <p className="py-10 text-center text-sm text-zinc-500">{text}</p>;

function PeriodSelect({ value, onChange, options = ["7d", "30d", "90d"] }: { value: string; onChange: (v: Period) => void; options?: string[] }) {
  const label: Record<string, string> = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", "365d": "Last 12 months" };
  return <div className="w-44"><Select aria-label="Period" value={value} onChange={(e) => onChange(e.target.value as Period)}>{options.map((o) => <option key={o} value={o}>{label[o]}</option>)}</Select></div>;
}

const revenueData = (rows: RevenuePoint[] | undefined) => (rows ?? []).map((r) => ({ date: r.date.slice(5), revenue: toNumber(r.revenue), orders: r.orderCount }));

// ── Overview ─────────────────────────────────────────────────────────────

function FunnelBars({ f }: { f: Funnel }) {
  const data = [{ step: "Page views", n: f.pageViews }, { step: "Product views", n: f.productViews }, { step: "Add to cart", n: f.addToCart }, { step: "Checkout", n: f.checkoutStarted }, { step: "Purchase", n: f.purchases }];
  return <div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={data}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="step" tick={{ fontSize: 12 }} /><YAxis allowDecimals={false} tick={{ fontSize: 12 }} /><Tooltip /><Bar dataKey="n" name="Events" fill={ORANGE} radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>;
}

function Overview() {
  const [period, setPeriod] = useState<Period>("30d");
  const o = useSWR(["an-overview", period], () => unwrap(getOverview(period)), { revalidateOnFocus: false });
  const r = useSWR(["an-rev-ov", period], () => unwrap(getRevenue(period, period === "90d" ? "week" : "day")), { revalidateOnFocus: false });
  const f = useSWR("an-funnel", () => unwrap(getFunnel()), { revalidateOnFocus: false });
  const d = o.data;
  return (
    <>
      <div className="mb-4 flex justify-end"><PeriodSelect value={period} onChange={setPeriod} /></div>
      <ErrorLine e={o.error} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard icon={IndianRupee} label="Revenue" value={formatINR(d?.revenue)} loading={o.isLoading} />
        <StatCard icon={ShoppingCart} label="Orders" value={d?.orders ?? 0} loading={o.isLoading} />
        <StatCard icon={UserPlus} label="New customers" value={d?.newCustomers ?? 0} loading={o.isLoading} />
        <StatCard icon={TrendingUp} label="Avg order value" value={formatINR(d?.averageOrderValue)} loading={o.isLoading} />
        <StatCard icon={Users} label="Total sessions" value={d?.sessions ?? 0} loading={o.isLoading} />
        <StatCard icon={Percent} label="Conversion rate" value={d?.conversionRate ?? "0%"} loading={o.isLoading} />
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Panel title="Revenue"><ErrorLine e={r.error} />{r.isLoading ? <ChartSkeleton /> : <div className="h-64"><ResponsiveContainer width="100%" height="100%"><LineChart data={revenueData(r.data)}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} /><Tooltip formatter={(v) => formatINR(Number(v))} /><Line type="monotone" dataKey="revenue" stroke={ORANGE} strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div>}</Panel>
        <Panel title="Conversion funnel (last 30 days)"><ErrorLine e={f.error} />{f.isLoading ? <ChartSkeleton /> : f.data ? <FunnelBars f={f.data} /> : null}</Panel>
      </div>
    </>
  );
}

// ── Revenue ──────────────────────────────────────────────────────────────

const revCols: ColumnDef<RevenuePoint>[] = [
  { header: "Date", accessorKey: "date" },
  { header: "Revenue", id: "revenue", accessorFn: (r) => toNumber(r.revenue), cell: ({ row }) => formatINR(row.original.revenue) },
  { header: "Orders", accessorKey: "orderCount" },
  { header: "Avg order value", id: "aov", accessorFn: (r) => toNumber(r.averageOrderValue), cell: ({ row }) => formatINR(row.original.averageOrderValue) },
];

function RevenueTab() {
  const [period, setPeriod] = useState<Period>("30d");
  const [groupBy, setGroupBy] = useState<"day" | "week" | "month">("day");
  const r = useSWR(["an-rev", period, groupBy], () => unwrap(getRevenue(period, groupBy)), { revalidateOnFocus: false, keepPreviousData: true });
  return (
    <>
      <div className="mb-4 flex flex-wrap justify-end gap-3">
        <PeriodSelect value={period} onChange={setPeriod} options={["7d", "30d", "90d", "365d"]} />
        <div className="w-36"><Select aria-label="Group by" value={groupBy} onChange={(e) => setGroupBy(e.target.value as typeof groupBy)}><option value="day">By day</option><option value="week">By week</option><option value="month">By month</option></Select></div>
      </div>
      <Panel title="Revenue over time">
        <ErrorLine e={r.error} />
        {r.isLoading ? <ChartSkeleton /> : <div className="h-72"><ResponsiveContainer width="100%" height="100%"><AreaChart data={revenueData(r.data)}><defs><linearGradient id="rev" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor={ORANGE} stopOpacity={0.35} /><stop offset="95%" stopColor={ORANGE} stopOpacity={0} /></linearGradient></defs><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} /><Tooltip formatter={(v) => formatINR(Number(v))} /><Area type="monotone" dataKey="revenue" stroke={ORANGE} strokeWidth={2} fill="url(#rev)" /></AreaChart></ResponsiveContainer></div>}
      </Panel>
      <div className="mt-4"><DataTable columns={revCols} data={r.data ?? []} loading={r.isLoading} getRowId={(x) => x.date} emptyTitle="No revenue in this period" /></div>
    </>
  );
}

// ── Funnel ───────────────────────────────────────────────────────────────

function FunnelTab() {
  const f = useSWR("an-funnel", () => unwrap(getFunnel()), { revalidateOnFocus: false });
  if (f.isLoading) return <ChartSkeleton />;
  if (f.error || !f.data) return <ErrorLine e={f.error ?? new Error("No funnel data")} />;
  const d = f.data;
  const steps = [
    { label: "Page views", n: d.pageViews, rate: null as string | null },
    { label: "Product views", n: d.productViews, rate: d.pageViewToProductView },
    { label: "Add to cart", n: d.addToCart, rate: d.productViewToCart },
    { label: "Checkout started", n: d.checkoutStarted, rate: d.cartToCheckout },
    { label: "Purchase", n: d.purchases, rate: d.checkoutToPurchase },
  ];
  const max = Math.max(...steps.map((s) => s.n), 1);
  return (
    <Panel title="Conversion funnel — last 30 days">
      <div className="mx-auto max-w-3xl space-y-1" role="list">
        {steps.map((s, i) => (
          <div key={s.label} role="listitem">
            {s.rate && <p className="pl-40 text-xs text-zinc-500">↓ {s.rate} continue</p>}
            <div className="flex items-center gap-3">
              <span className="w-36 shrink-0 text-right text-sm font-medium text-secondary">{s.label}</span>
              <div className="h-11 flex-1 rounded-lg bg-zinc-100">
                <div className="flex h-full items-center justify-end rounded-lg px-3 text-sm font-semibold text-white" style={{ width: `${Math.max(8, (s.n / max) * 100)}%`, background: ORANGE, opacity: 1 - i * 0.14, minWidth: "3rem" }}>{s.n.toLocaleString("en-IN")}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-5 text-center text-sm text-zinc-600">Overall conversion (page views → purchases): <strong className="text-secondary">{d.overallConversion}</strong></p>
    </Panel>
  );
}

// ── Products ─────────────────────────────────────────────────────────────

function ProductsTable({ metric }: { metric: "views" | "purchases" | "revenue" }) {
  const [period, setPeriod] = useState<"7d" | "30d">("30d");
  const t = useSWR(["an-top", metric, period], () => unwrap(getTopProducts({ period, metric, limit: 10 })), { revalidateOnFocus: false });
  const cols: ColumnDef<TopProduct>[] = [
    { header: "#", id: "rank", enableSorting: false, cell: ({ row }) => row.index + 1 },
    { header: "Product", accessorKey: "name", cell: ({ row }) => <Link href={`/products/${row.original.productId}/edit`} className="font-medium text-secondary hover:text-primary">{row.original.name}</Link> },
    metric === "revenue" ? { header: "Revenue", id: "v", accessorFn: (r) => toNumber(r.revenue), cell: ({ row }) => formatINR(row.original.revenue) } : { header: metric === "views" ? "Views" : "Units sold", id: "v", accessorFn: (r) => r.count ?? 0 },
  ];
  return <DataTable columns={cols} data={t.data ?? []} loading={t.isLoading} error={t.error ? (t.error as Error).message : null} getRowId={(r) => r.productId} emptyTitle="No data for this period" toolbar={<Select aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value as "7d" | "30d")} className="w-44"><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option></Select>} />;
}

function ProductsTab() {
  return (
    <Tabs defaultValue="views">
      <TabsList><TabsTrigger value="views">Most viewed</TabsTrigger><TabsTrigger value="purchases">Most purchased</TabsTrigger><TabsTrigger value="revenue">Most revenue</TabsTrigger></TabsList>
      <TabsContent value="views"><ProductsTable metric="views" /></TabsContent>
      <TabsContent value="purchases"><ProductsTable metric="purchases" /></TabsContent>
      <TabsContent value="revenue"><ProductsTable metric="revenue" /></TabsContent>
    </Tabs>
  );
}

// ── Traffic ──────────────────────────────────────────────────────────────

const trafficCols: ColumnDef<TrafficSource>[] = [
  { header: "Source", accessorKey: "source" }, { header: "Sessions", accessorKey: "sessions" }, { header: "Conversions", accessorKey: "conversions" },
  { header: "Revenue", id: "revenue", accessorFn: (r) => toNumber(r.revenue), cell: ({ row }) => formatINR(row.original.revenue) },
];

function TrafficTab() {
  const [period, setPeriod] = useState<"7d" | "30d">("30d");
  const t = useSWR(["an-traffic", period], () => unwrap(getTrafficSources(period)), { revalidateOnFocus: false, keepPreviousData: true });
  const rows = t.data ?? [];
  return (
    <>
      <div className="mb-4 flex justify-end"><div className="w-44"><Select aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value as "7d" | "30d")}><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option></Select></div></div>
      <ErrorLine e={t.error} />
      <Panel title="Sessions by source">
        {t.isLoading ? <ChartSkeleton /> : rows.length === 0 ? <Empty text="No sessions recorded in this period." /> : (
          <div className="h-72"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={rows} dataKey="sessions" nameKey="source" outerRadius={100} label>{rows.map((_, i) => <Cell key={i} fill={PIE[i % PIE.length]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div>
        )}
      </Panel>
      <div className="mt-4"><DataTable columns={trafficCols} data={rows} loading={t.isLoading} getRowId={(r) => r.source} emptyTitle="No traffic data" /></div>
    </>
  );
}

// ── Cohorts ──────────────────────────────────────────────────────────────

function CohortsTab() {
  const c = useSWR("an-cohorts", () => unwrap(getCohorts()), { revalidateOnFocus: false });
  if (c.isLoading) return <ChartSkeleton />;
  if (c.error) return <ErrorLine e={c.error} />;
  const rows: CohortRow[] = c.data ?? [];
  const weeks = Array.from({ length: 8 }, (_, i) => `week${i}` as const);
  return (
    <Panel title="Weekly signup cohorts — % of each cohort that ordered in week N">
      {rows.every((r) => r.customersAcquired === 0) ? <Empty text="No customers signed up in the last 8 weeks." /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-separate border-spacing-1 text-center text-xs">
            <thead><tr className="text-zinc-500"><th className="text-left font-semibold">Cohort (week of)</th><th className="font-semibold">Customers</th>{weeks.map((w, i) => <th key={w} className="font-semibold">Wk {i}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.cohortWeek}>
                  <td className="whitespace-nowrap text-left font-medium text-secondary">{r.cohortWeek}</td><td className="font-semibold">{r.customersAcquired}</td>
                  {weeks.map((w) => { const v = r[w] as number | null; return (
                    <td key={w} className="rounded-md py-2 font-semibold" style={v == null ? { background: "#F4F4F5", color: "#A1A1AA" } : { background: `rgba(255,107,0,${Math.max(0.06, v / 100)})`, color: v > 55 ? "#fff" : "#1A1A2E" }} title={v == null ? "Not reached yet" : `${v}%`}>{v == null ? "·" : `${v}%`}</td>
                  ); })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-zinc-500">Week 0 is the signup week (100% by definition). Later weeks show the share of the cohort that placed a non-cancelled order. “·” = week not reached yet.</p>
    </Panel>
  );
}

// ── Events ───────────────────────────────────────────────────────────────

const eventCols: ColumnDef<VisitorEvent>[] = [
  { header: "Event", accessorKey: "eventType", cell: ({ row }) => <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-semibold text-zinc-700">{statusLabel(row.original.eventType)}</span> },
  { header: "Page", accessorKey: "pageUrl", cell: ({ row }) => <span className="block max-w-xs truncate font-mono text-xs" title={row.original.pageUrl}>{row.original.pageUrl}</span> },
  { header: "Visitor", accessorKey: "anonymousId", cell: ({ row }) => <span className="font-mono text-xs" title={row.original.anonymousId}>{row.original.anonymousId.slice(0, 8)}…</span> },
  { header: "Customer", id: "customer", enableSorting: false, cell: ({ row }) => (row.original.customerId ? <Link href={`/customers/${row.original.customerId}`} className="text-primary hover:underline">View</Link> : "—") },
  { header: "Time", accessorKey: "createdAt", cell: ({ row }) => formatDateTime(row.original.createdAt) },
];

function EventsTab() {
  const t = usePaged<VisitorEvent, { eventType: string; sessionId: string }>("analytics-events", (q) => getAnalyticsEvents({ page: q.page, limit: 50, eventType: q.eventType || undefined, sessionId: q.sessionId.trim() || undefined }), { eventType: "", sessionId: "" }, 50);
  return (
    <DataTable columns={eventCols} data={t.rows} loading={t.loading} error={t.error} getRowId={(e) => e.id} pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }} emptyTitle="No events captured yet"
      toolbar={<>
        <div className="w-56"><Select aria-label="Event type" value={t.filters.eventType} onChange={(e) => t.setFilter("eventType", e.target.value)}><option value="">All event types</option>{EVENT_TYPES.map((e) => <option key={e} value={e}>{statusLabel(e)}</option>)}</Select></div>
        <div className="w-64"><Input aria-label="Session ID" placeholder="Filter by session ID" value={t.filters.sessionId} onChange={(e) => t.setFilter("sessionId", e.target.value)} className="font-mono text-xs" /></div>
      </>} />
  );
}

// ── page ─────────────────────────────────────────────────────────────────

export function AnalyticsView() {
  return (
    <>
      <PageHeader title="Analytics" subtitle="Revenue, funnels, products, traffic and retention" />
      <Tabs defaultValue="overview">
        <TabsList>
          {["overview", "revenue", "funnel", "products", "traffic", "cohorts", "events"].map((t) => <TabsTrigger key={t} value={t}>{statusLabel(t)}</TabsTrigger>)}
        </TabsList>
        <TabsContent value="overview"><Overview /></TabsContent>
        <TabsContent value="revenue"><RevenueTab /></TabsContent>
        <TabsContent value="funnel"><FunnelTab /></TabsContent>
        <TabsContent value="products"><ProductsTab /></TabsContent>
        <TabsContent value="traffic"><TrafficTab /><TrafficSources /></TabsContent>
        <TabsContent value="cohorts"><CohortsTab /></TabsContent>
        <TabsContent value="events"><EventsTab /></TabsContent>
      </Tabs>
    </>
  );
}
