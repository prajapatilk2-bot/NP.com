"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ADMIN_ROLES, WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { formatDateTime, formatINR, statusLabel } from "@/lib/format";
import { listRto, rtoRefund, rtoRestock, type Shipment } from "@/lib/api/shipping";
import { customerOf, useRun } from "./common";

export function RtoQueue() {
  const { data, isLoading, error, mutate } = useSWR("shipping-rto", () => unwrap(listRto()), { refreshInterval: 30_000 });
  const { run, busy } = useRun(() => mutate());
  const [refund, setRefund] = useState<Shipment | null>(null);
  const columns: ColumnDef<Shipment, any>[] = [ // eslint-disable-line @typescript-eslint/no-explicit-any
    { header: "Order #", id: "o", accessorFn: (r) => r.order.orderNumber, cell: ({ getValue }) => <span className="font-semibold">{getValue()}</span> },
    { header: "Customer", id: "c", accessorFn: (r) => customerOf(r.order) },
    { header: "AWB", accessorKey: "awb", cell: ({ getValue }) => <span className="font-mono text-xs">{getValue() ?? "—"}</span> },
    { header: "Status", accessorKey: "status", cell: ({ getValue }) => <StatusBadge status={getValue() === "RTO_DELIVERED" ? "COMPLETED" : "PENDING"} label={statusLabel(getValue())} /> },
    { header: "Payment", id: "p", accessorFn: (r) => r.order.paymentMethod, cell: ({ row }) => <span className="text-xs">{row.original.order.paymentMethod.replace("_", " ")} · {formatINR(row.original.order.totalAmount)}</span> },
    { header: "Stock", id: "s", cell: ({ row }) => <StatusBadge status={row.original.restocked ? "COMPLETED" : "PENDING"} label={row.original.restocked ? `Restocked ${formatDateTime(row.original.restockedAt)}` : "Not restocked"} /> },
    { header: "", id: "a", enableSorting: false, cell: ({ row }) => (
      <RequireRole role={WRITE_ROLES}>
        <div className="flex justify-end gap-2">
          {!row.original.restocked && <Button size="sm" variant="outline" disabled={!!busy} loading={busy === `s${row.original.id}`} onClick={() => run(`s${row.original.id}`, () => rtoRestock(row.original.id), "Stock restocked")}>Mark Stock Restocked</Button>}
          {row.original.refundable && !(row.original.order.refunds?.length) && <RequireRole role={ADMIN_ROLES}><Button size="sm" disabled={!!busy} onClick={() => setRefund(row.original)}>Initiate Refund</Button></RequireRole>}
        </div>
      </RequireRole>) },
  ];
  return (
    <div className="space-y-4">
      <PageHeader title="Returns to origin" subtitle="Parcels coming back. Delivered returns restock automatically and refund prepaid orders." />
      <DataTable columns={columns} data={data ?? []} loading={isLoading} error={error ? (error as Error).message : null} getRowId={(r) => r.id} emptyTitle="No RTO shipments" emptyText="Returned parcels will appear here." />
      <ConfirmDialog open={!!refund} onOpenChange={(o) => !o && setRefund(null)} title="Refund this order?" confirmLabel="Refund in full" destructive description={`Refund ${formatINR(refund?.order.totalAmount)} for order ${refund?.order.orderNumber} to the customer's original payment method via Razorpay.`}
        onConfirm={async () => { if (refund) await run("refund", () => rtoRefund(refund.id), "Refund initiated"); setRefund(null); }} />
    </div>
  );
}
