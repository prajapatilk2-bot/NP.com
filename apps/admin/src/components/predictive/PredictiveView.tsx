"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Clock, RefreshCw, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { AutoManagedBadge } from "@/components/segments/AutoManagedBadge";
import { Button } from "@/components/ui/Button";
import { ChurnBadge } from "@/components/ui/ChurnBadge";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { getPredictiveStats, RFM_SEGMENT_NAMES, recomputePredictive, type PredictiveStats } from "@/lib/api/predictive";
import { formatDateTime, formatINR } from "@/lib/format";

type Top = PredictiveStats["topLtvCustomers"][number];
type SegRow = { segment: string; count: number; avgLtv: number };

const RISK = [
  { key: "low", label: "Low Risk", range: "0–33", tone: "text-green-700 bg-green-50" },
  { key: "medium", label: "Medium Risk", range: "34–66", tone: "text-amber-700 bg-amber-50" },
  { key: "high", label: "High Risk", range: "67–100", tone: "text-red-700 bg-red-50" },
] as const;

export function PredictiveView() {
  const { addToast } = useToast();
  const { data, error, isLoading, mutate } = useSWR("predictive-stats", () => unwrap(getPredictiveStats()), { revalidateOnFocus: false });
  const [busy, setBusy] = useState(false);

  const recompute = async () => {
    setBusy(true);
    const r = await recomputePredictive();
    if (r.error) { addToast(r.error.message, "error"); setBusy(false); return; }
    addToast("Recompute queued — results appear in a few moments", "success");
    // The job runs in the background; poll a few times for the new timestamp, then stop.
    const before = data?.lastComputedAt ?? null;
    for (let i = 0; i < 12; i++) {
      await new Promise((res) => setTimeout(res, 2500));
      const fresh = await mutate();
      if (fresh && fresh.lastComputedAt !== before) { addToast("Predictive scores updated", "success"); break; }
    }
    setBusy(false);
  };

  const total = data ? data.churnDistribution.low + data.churnDistribution.medium + data.churnDistribution.high : 0;
  const pct = (n: number) => (total ? `${((n / total) * 100).toFixed(1)}%` : "0%");

  const segRows: SegRow[] = RFM_SEGMENT_NAMES.map((s) => ({ segment: s, count: data?.rfmSegmentBreakdown[s]?.count ?? 0, avgLtv: data?.rfmSegmentBreakdown[s]?.avgLtv ?? 0 }));
  const segCols: ColumnDef<SegRow>[] = [
    { header: "Segment", accessorKey: "segment", cell: ({ row }) => <span className="font-semibold text-secondary">{row.original.segment}</span> },
    { header: "Customers", accessorKey: "count" },
    { header: "Avg Predicted LTV", accessorKey: "avgLtv", cell: ({ row }) => formatINR(row.original.avgLtv) },
    { header: "Action", id: "action", enableSorting: false, cell: ({ row }) => <Button asChild variant="ghost" size="sm"><Link href={`/customers?rfmSegment=${encodeURIComponent(row.original.segment)}`}>View Segment</Link></Button> },
  ];
  const topCols: ColumnDef<Top & { rank: number }>[] = [
    { header: "Rank", accessorKey: "rank" },
    { header: "Name", id: "name", accessorFn: (c) => `${c.firstName} ${c.lastName}`.trim(), cell: ({ row }) => <Link href={`/customers/${row.original.id}`} className="font-semibold text-primary hover:underline">{`${row.original.firstName} ${row.original.lastName}`.trim() || "—"}</Link> },
    { header: "Email", accessorKey: "email" },
    { header: "Segment", id: "segment", accessorFn: (c) => c.rfmSegment ?? "", cell: ({ row }) => (row.original.rfmSegment ? <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-semibold text-zinc-700">{row.original.rfmSegment}</span> : "—") },
    { header: "Predicted LTV", accessorKey: "predictedLtv", cell: ({ row }) => formatINR(row.original.predictedLtv) },
    { header: "Churn Score", id: "churn", accessorFn: (c) => c.churnScore ?? -1, cell: ({ row }) => <ChurnBadge score={row.original.churnScore} /> },
  ];

  return (
    <>
      <PageHeader title="Predictive Analytics" subtitle="RFM scoring, churn risk and predicted lifetime value per customer"
        actions={<RequireRole role={WRITE_ROLES}><Button onClick={recompute} loading={busy} disabled={busy}><RefreshCw className="h-4 w-4" aria-hidden /> Recompute Now</Button></RequireRole>} />
      {error ? <p role="alert" className="text-error">{(error as Error).message}</p> : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="card flex items-center gap-3 p-4"><Clock className="h-5 w-5 text-primary" aria-hidden /><div><p className="text-sm text-zinc-500">Last computed</p>{isLoading ? <Skeleton className="h-6 w-40" /> : <p className="font-semibold text-secondary">{data?.lastComputedAt ? formatDateTime(data.lastComputedAt) : "Never"}</p>}</div></div>
            <div className="card flex items-center gap-3 p-4"><Users className="h-5 w-5 text-primary" aria-hidden /><div><p className="text-sm text-zinc-500">Total customers scored</p>{isLoading ? <Skeleton className="h-6 w-16" /> : <p className="font-semibold text-secondary">{data?.totalCustomersScored ?? 0}</p>}</div></div>
          </div>

          <section aria-label="Churn distribution">
            <h2 className="mb-3 font-display text-lg font-bold text-secondary">Churn distribution</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {RISK.map((r) => (
                <div key={r.key} className="card p-4" data-testid={`churn-${r.key}`}>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${r.tone}`}>{r.label} ({r.range})</span>
                  {isLoading ? <Skeleton className="mt-3 h-8 w-20" /> : <p className="mt-3 font-display text-3xl font-extrabold text-secondary">{data?.churnDistribution[r.key] ?? 0}</p>}
                  <p className="text-sm text-zinc-500">{isLoading ? "" : `${pct(data?.churnDistribution[r.key] ?? 0)} of scored customers`}</p>
                </div>
              ))}
            </div>
          </section>

          <section aria-label="RFM segment breakdown">
            <h2 className="mb-3 font-display text-lg font-bold text-secondary">RFM segment breakdown</h2>
            <DataTable columns={segCols} data={segRows} loading={isLoading} getRowId={(r) => r.segment} emptyTitle="No scores yet" emptyText="Run “Recompute Now” to score your customers." />
          </section>

          <section aria-label="Top customers by predicted LTV">
            <h2 className="mb-3 font-display text-lg font-bold text-secondary">Top 10 by predicted LTV</h2>
            <DataTable columns={topCols} data={(data?.topLtvCustomers ?? []).map((c, i) => ({ ...c, rank: i + 1 }))} loading={isLoading} getRowId={(c) => c.id} emptyTitle="No scored customers yet" emptyText="Run “Recompute Now” to calculate predicted LTV." />
          </section>

          <section aria-label="Smart segments">
            <h2 className="mb-3 font-display text-lg font-bold text-secondary">Smart segments</h2>
            {isLoading ? <Skeleton className="h-32 w-full" /> : (data?.smartSegments.length ?? 0) === 0 ? <div className="card p-6 text-center text-sm text-zinc-500">Smart segments are created after the first compute.</div> : (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data!.smartSegments.map((s) => (
                  <li key={s.id} className="card p-4">
                    <div className="flex items-start justify-between gap-2"><Link href={`/segments/${s.id}`} className="font-semibold text-secondary hover:text-primary">{s.name}</Link><AutoManagedBadge /></div>
                    <p className="mt-2 font-display text-2xl font-extrabold text-secondary">{s.memberCount}</p>
                    <p className="text-xs text-zinc-500">members · updated {s.lastSyncAt ? formatDateTime(s.lastSyncAt) : "never"}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}
