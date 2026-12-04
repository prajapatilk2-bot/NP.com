"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Eye, Globe, IndianRupee, Monitor, Pause, Play, Smartphone, Tablet, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { getAnalyticsSummary, getLive, getLiveCount, type LiveSession } from "@/lib/api/analytics";
import { unwrap } from "@/lib/api/client";
import { cn } from "@/lib/cn";
import { formatINR, fullName } from "@/lib/format";

const DeviceIcon = ({ type }: { type: string | null }) => {
  const cls = "h-4 w-4 text-zinc-500";
  const label = type ?? "unknown";
  const Icon = type === "mobile" ? Smartphone : type === "tablet" ? Tablet : type === "desktop" ? Monitor : Globe;
  return <span title={label} className="inline-flex"><Icon className={cls} aria-label={label} /></span>;
};

export function duration(from: string, to: string) {
  const s = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

const source = (s: LiveSession) => s.utmSource ?? (s.referrer ? (() => { try { return new URL(s.referrer).hostname; } catch { return "Referral"; } })() : "Direct");

const columns: ColumnDef<LiveSession>[] = [
  { header: "Current page", accessorKey: "currentPage", cell: ({ row }) => <span className="block max-w-xs truncate font-mono text-xs" title={row.original.currentPage ?? ""}>{row.original.currentPage ?? "—"}</span> },
  { header: "Device", accessorKey: "deviceType", cell: ({ row }) => <DeviceIcon type={row.original.deviceType} /> },
  { header: "Duration", id: "duration", accessorFn: (s) => new Date(s.lastSeenAt).getTime() - new Date(s.startedAt).getTime(), cell: ({ row }) => duration(row.original.startedAt, row.original.lastSeenAt) },
  { header: "Pages", accessorKey: "pageCount" },
  { header: "Visitor", id: "visitor", enableSorting: false, cell: ({ row }) => row.original.customer
      ? <Link href={`/customers/${row.original.customer.id}`} className="font-medium text-primary hover:underline">{fullName(row.original.customer)}</Link>
      : <span className="text-zinc-500" title={row.original.anonymousId}>Anonymous</span> },
  { header: "Source", id: "source", accessorFn: source },
  { header: "", id: "converted", enableSorting: false, cell: ({ row }) => (row.original.isConverted ? <span className="rounded-full bg-success/10 px-2.5 py-0.5 text-xs font-semibold text-green-700">Converted</span> : null) },
];

export function VisitorsView() {
  const [paused, setPaused] = useState(false);
  const [updated, setUpdated] = useState<Date | null>(null);
  const count = useSWR("live-count", () => unwrap(getLiveCount()), { refreshInterval: paused ? 0 : 10_000, revalidateOnFocus: false });
  const live = useSWR("live", () => unwrap(getLive()), { refreshInterval: paused ? 0 : 15_000, revalidateOnFocus: false, keepPreviousData: true, onSuccess: () => setUpdated(new Date()) });
  const summary = useSWR("visitors-summary", () => unwrap(getAnalyticsSummary()), { refreshInterval: paused ? 0 : 30_000, revalidateOnFocus: false });
  const s = summary.data;
  const n = count.data?.count ?? live.data?.count;

  return (
    <>
      <PageHeader title="Visitors" subtitle="Who is on the site right now (sessions active in the last 5 minutes)"
        actions={<>
          <span className="flex items-center gap-2 text-xs text-zinc-500" role="status">
            <span className={cn("relative flex h-2.5 w-2.5", paused && "opacity-40")}>{!paused && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75" />}<span className={cn("relative inline-flex h-2.5 w-2.5 rounded-full", paused ? "bg-zinc-400" : "bg-success")} /></span>
            <span className="font-semibold uppercase tracking-wide">{paused ? "Paused" : "Live"}</span>
            {updated && <span>Updated {updated.toLocaleTimeString()}</span>}
          </span>
          <Button variant="outline" size="sm" onClick={() => setPaused((p) => !p)} aria-pressed={paused}>{paused ? <><Play className="h-4 w-4" aria-hidden /> Resume</> : <><Pause className="h-4 w-4" aria-hidden /> Pause</>}</Button>
        </>} />

      <div className="card mb-6 flex items-center gap-4 p-5">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary"><Users className="h-6 w-6" aria-hidden /></div>
        <div>
          {count.isLoading && n === undefined ? <div className="h-8 w-16 animate-pulse rounded bg-zinc-100" /> : <p className="font-display text-3xl font-extrabold text-secondary" aria-live="polite">{n ?? 0}</p>}
          <p className="text-sm text-zinc-500">{n === 1 ? "visitor" : "visitors"} on site right now</p>
        </div>
      </div>
      {(count.error || live.error) && <p role="alert" className="mb-3 text-sm text-error">{((count.error ?? live.error) as Error).message}</p>}

      <DataTable columns={columns} data={live.data?.sessions ?? []} loading={live.isLoading} getRowId={(r) => r.sessionId} emptyTitle="No visitors right now" emptyText="Sessions appear here as soon as someone browses the storefront." />
      {live.data && live.data.count > live.data.sessions.length && <p className="mt-2 text-xs text-zinc-500">Showing the {live.data.sessions.length} most recent of {live.data.count} active sessions.</p>}

      <h2 className="mb-3 mt-8 font-display font-bold text-secondary">Today</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Eye} label="Page views today" value={s?.pageViewsToday ?? 0} loading={summary.isLoading} />
        <StatCard icon={Users} label="Sessions today" value={s?.sessionsToday ?? 0} loading={summary.isLoading} />
        <StatCard icon={UserPlus} label="New customers today" value={s?.newCustomersToday ?? 0} loading={summary.isLoading} />
        <StatCard icon={IndianRupee} label="Revenue today" value={formatINR(s?.revenueToday)} loading={summary.isLoading} />
      </div>
      {summary.error && <p role="alert" className="mt-3 text-sm text-error">{(summary.error as Error).message}</p>}
    </>
  );
}
