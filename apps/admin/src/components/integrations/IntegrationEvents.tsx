"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { DateRangePicker, emptyRange, rangeToIso, type DateRange } from "@/components/ui/DateRangePicker";
import { Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/context/ToastContext";
import { usePaged } from "@/hooks/usePaged";
import { unwrap } from "@/lib/api/client";
import { EVENT_STATUSES, getIntegrationStatus, listIntegrationEvents, PLATFORM_ENUMS, retryIntegrationEvent, type IntegrationEvent } from "@/lib/api/integrations";
import { formatDateTime, statusLabel } from "@/lib/format";

const PLATFORM_TONE: Record<string, string> = { META: "bg-blue-100 text-blue-700", GOOGLE: "bg-red-100 text-red-700", TIKTOK: "bg-zinc-800 text-white", PINTEREST: "bg-rose-100 text-rose-700" };
const TONE_STATUS: Record<string, string> = { SENT: "PAID", PENDING: "PENDING", RETRYING: "PROCESSING", FAILED: "FAILED", DEAD: "CANCELLED" }; // reuse StatusBadge colours

export function IntegrationEvents() {
  const { addToast } = useToast();
  const [range, setRange] = useState<DateRange>(emptyRange);
  const t = usePaged<IntegrationEvent, { platform: string; status: string; dateFrom: string; dateTo: string }>("integration-events", (q) => listIntegrationEvents({ page: q.page, limit: q.limit, platform: q.platform, status: q.status, dateFrom: q.dateFrom, dateTo: q.dateTo }), { platform: "", status: "", dateFrom: "", dateTo: "" });
  const status = useSWR("integration-status", () => unwrap(getIntegrationStatus()), { revalidateOnFocus: false, refreshInterval: 60_000 }); // dead-event counter refreshes every 60s
  const [retry, setRetry] = useState<IntegrationEvent | null>(null);
  const dead = status.data?.deadTotal ?? 0;

  const columns: ColumnDef<IntegrationEvent>[] = [
    { header: "Platform", accessorKey: "platform", cell: ({ row }) => <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${PLATFORM_TONE[row.original.platform] ?? ""}`}>{statusLabel(row.original.platform)}</span> },
    { header: "Event", accessorKey: "eventName" },
    { header: "Event ID", accessorKey: "eventId", cell: ({ row }) => <span className="block max-w-[14rem] truncate font-mono text-xs" title={row.original.eventId}>{row.original.eventId}</span> },
    { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={TONE_STATUS[row.original.status] ?? "PENDING"} label={statusLabel(row.original.status)} /> },
    { header: "Attempts", accessorKey: "attempts" },
    { header: "Sent at", accessorKey: "sentAt", cell: ({ row }) => (row.original.sentAt ? formatDateTime(row.original.sentAt) : "—") },
    { header: "Created", accessorKey: "createdAt", cell: ({ row }) => formatDateTime(row.original.createdAt) },
    { header: "Error", accessorKey: "errorMessage", cell: ({ row }) => <span className="block max-w-[16rem] truncate text-error" title={row.original.errorMessage ?? ""}>{row.original.errorMessage ?? ""}</span> },
    { header: "", id: "actions", enableSorting: false, cell: ({ row }) => row.original.status === "DEAD" ? <RequireRole role={["ADMIN"]}><Button variant="outline" size="sm" onClick={() => setRetry(row.original)}>Retry</Button></RequireRole> : null },
  ];
  const toolbar = (
    <div className="flex flex-wrap items-end gap-2">
      <div className="w-40"><Select aria-label="Platform" value={t.filters.platform} onChange={(e) => t.setFilter("platform", e.target.value)}><option value="">All platforms</option>{PLATFORM_ENUMS.map((p) => <option key={p} value={p}>{statusLabel(p)}</option>)}</Select></div>
      <div className="w-40"><Select aria-label="Status" value={t.filters.status} onChange={(e) => t.setFilter("status", e.target.value)}><option value="">All statuses</option>{EVENT_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select></div>
      <DateRangePicker value={range} onChange={(r) => { setRange(r); const { from, to } = rangeToIso(r); t.setFilter("dateFrom", from ?? ""); t.setFilter("dateTo", to ?? ""); }} />
    </div>
  );

  return (
    <RequireRole role={["ADMIN"]} fallback={<p className="text-zinc-500">You don’t have access to Integrations.</p>}>
      <PageHeader title="Integration events" subtitle="Server-side events sent to ad platforms (payloads contain hashed identifiers only)"
        actions={<><span role="status" className={`rounded-full px-3 py-1 text-sm font-semibold ${dead > 0 ? "bg-error/10 text-red-700" : "bg-zinc-100 text-zinc-600"}`}>Dead events: {status.isLoading ? "…" : dead}</span><Button asChild variant="outline"><Link href="/integrations">Back</Link></Button></>} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(e) => e.id} toolbar={toolbar}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        renderExpanded={(e) => <pre className="max-h-72 overflow-auto rounded-lg bg-zinc-50 p-3 text-xs text-zinc-700">{JSON.stringify(e.payload, null, 2)}</pre>}
        emptyTitle="No events yet" emptyText="Events appear here once a platform is configured and visitors or orders trigger them." />
      <ConfirmDialog open={!!retry} onOpenChange={(o) => !o && setRetry(null)} title="Retry this event?" confirmLabel="Retry"
        description={<>“{retry?.eventName}” ({retry?.platform}) will be reset and queued again. Platforms de-duplicate by event ID, so a repeat is safe.</>}
        onConfirm={async () => { if (!retry) return; const r = await retryIntegrationEvent(retry.id); if (r.error) { addToast(r.error.message, "error"); return; } addToast("Event queued for retry", "success"); await Promise.all([t.mutate(), status.mutate()]); }} />
    </RequireRole>
  );
}
