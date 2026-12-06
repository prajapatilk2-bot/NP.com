"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/FormField";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { formatDate, formatDateTime, statusLabel } from "@/lib/format";
import { getActiveShipments, handToCourier, markShipmentDelivered, type Shipment } from "@/lib/api/shipping";
import { customerOf, useRun } from "./common";

function Timeline({ s }: { s: Shipment }) {
  const ev = s.trackingEvents ?? [];
  if (!ev.length) return <p className="p-4 text-sm text-zinc-500">No tracking events yet.</p>;
  return <ol className="space-y-2 p-4">{ev.map((e) => <li key={e.id} className="flex gap-3 text-sm"><span className="w-40 shrink-0 text-zinc-500">{formatDateTime(e.timestamp)}</span><span><b>{statusLabel(e.status)}</b>{e.location ? ` · ${e.location}` : ""}{e.description ? ` — ${e.description}` : ""}</span></li>)}</ol>;
}

export function ActiveShipments() {
  const [status, setStatus] = useState("");
  const { data, isLoading, error, mutate } = useSWR(["shipping-active", status], () => unwrap(getActiveShipments(status || undefined)), { refreshInterval: 30_000 });
  const { run, busy } = useRun(() => mutate());
  const columns: ColumnDef<Shipment, any>[] = [ // eslint-disable-line @typescript-eslint/no-explicit-any
    { header: "Order #", id: "o", accessorFn: (r) => r.order.orderNumber, cell: ({ getValue }) => <span className="font-semibold">{getValue()}</span> },
    { header: "Customer", id: "c", accessorFn: (r) => customerOf(r.order) },
    { header: "AWB", accessorKey: "awb", cell: ({ getValue }) => <span className="font-mono text-xs">{getValue() ?? "—"}</span> },
    { header: "Courier", accessorKey: "courierName", cell: ({ getValue }) => getValue() ?? "—" },
    { header: "Status", accessorKey: "status", cell: ({ getValue }) => <StatusBadge status={getValue()} label={statusLabel(getValue())} /> },
    { header: "Last update", id: "lu", accessorFn: (r) => r.lastUpdate ?? r.updatedAt, cell: ({ getValue }) => formatDateTime(getValue()) },
    { header: "ETA", accessorKey: "estimatedDeliveryDate", cell: ({ getValue }) => (getValue() ? formatDate(getValue()) : "—") },
    { header: "", id: "a", enableSorting: false, cell: ({ row }) => (
      <div className="flex justify-end gap-2">
        {row.original.trackingUrl && <Button asChild variant="outline" size="sm"><a href={row.original.trackingUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" aria-hidden />Track</a></Button>}
        <RequireRole role={WRITE_ROLES}>
          {row.original.status === "VERIFIED" && <Button size="sm" variant="outline" disabled={!!busy} loading={busy === `h${row.original.id}`} onClick={() => run(`h${row.original.id}`, () => handToCourier(row.original.id), "Handed to courier")}>Hand to courier</Button>}
          {row.original.status !== "VERIFIED" && <Button size="sm" variant="ghost" disabled={!!busy} loading={busy === `d${row.original.id}`} onClick={() => run(`d${row.original.id}`, () => markShipmentDelivered(row.original.id), "Marked delivered")}>Mark delivered</Button>}
        </RequireRole>
      </div>) },
  ];
  return (
    <div className="space-y-4">
      <PageHeader title="Active shipments" subtitle="Verified and in-flight parcels. Click a row's order number to expand its tracking timeline." />
      <DataTable columns={columns} data={data ?? []} loading={isLoading} error={error ? (error as Error).message : null} getRowId={(r) => r.id} renderExpanded={(r) => <Timeline s={r} />}
        toolbar={<div className="w-56"><Select aria-label="Status filter" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All active</option><option value="VERIFIED">Verified</option><option value="PICKUP_SCHEDULED">Pickup scheduled</option><option value="IN_TRANSIT">In transit</option><option value="OUT_FOR_DELIVERY">Out for delivery</option><option value="NDR">NDR</option></Select></div>}
        emptyTitle="No active shipments" emptyText="Verified shipments and parcels in transit show up here." />
    </div>
  );
}
