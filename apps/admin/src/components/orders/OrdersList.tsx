"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useState } from "react";
import { DataTable } from "@/components/ui/DataTable";
import { DateRangePicker, emptyRange, rangeToIso, type DateRange } from "@/components/ui/DateRangePicker";
import { ExportButton } from "@/components/ui/ExportButton";
import { Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { usePaged } from "@/hooks/usePaged";
import { listOrders } from "@/lib/api/orders";
import { formatDateTime, formatINR, statusLabel } from "@/lib/format";
import { ORDER_STATUSES, PAYMENT_STATUSES, type OrderListRow } from "@/types/api";

const email = (o: OrderListRow) => o.customer?.email ?? o.guestEmail ?? "Guest";

export function OrdersList() {
  const [range, setRange] = useState<DateRange>(emptyRange);
  const t = usePaged<OrderListRow, { status: string; paymentStatus: string; dateFrom: string; dateTo: string }>("orders", (q) => listOrders({ page: q.page, limit: q.limit, search: q.search, status: q.status as never, paymentStatus: q.paymentStatus as never, dateFrom: q.dateFrom || undefined, dateTo: q.dateTo || undefined }), { status: "", paymentStatus: "", dateFrom: "", dateTo: "" });

  const columns: ColumnDef<OrderListRow>[] = [
    { header: "Order", accessorKey: "orderNumber", cell: ({ row }) => <Link href={`/orders/${row.original.id}`} className="font-semibold text-primary hover:underline">{row.original.orderNumber}</Link> },
    { header: "Customer", id: "customer", accessorFn: email },
    { header: "Items", id: "items", accessorFn: (o) => o._count.items },
    { header: "Total", id: "total", accessorFn: (o) => Number(o.totalAmount), cell: ({ row }) => formatINR(row.original.totalAmount) },
    { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { header: "Payment", accessorKey: "paymentStatus", cell: ({ row }) => <StatusBadge status={row.original.paymentStatus} /> },
    { header: "Date", accessorKey: "createdAt", cell: ({ row }) => formatDateTime(row.original.createdAt) },
    { header: "", id: "view", enableSorting: false, cell: ({ row }) => <Link href={`/orders/${row.original.id}`} className="text-sm font-semibold text-primary hover:underline">View</Link> },
  ];

  return (
    <>
      <PageHeader title="Orders" actions={<ExportButton rows={t.rows} filename="orders" columns={[{ header: "Order", value: (o) => o.orderNumber }, { header: "Customer", value: email }, { header: "Items", value: (o) => o._count.items }, { header: "Total", value: (o) => o.totalAmount }, { header: "Status", value: (o) => o.status }, { header: "Payment", value: (o) => o.paymentStatus }, { header: "Date", value: (o) => o.createdAt }]} />} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(o) => o.id}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        search={{ value: t.search, onChange: t.setSearch, placeholder: "Order no., email or phone…" }}
        emptyTitle="No orders match" emptyText="Adjust the filters or date range."
        toolbar={<>
          <Select aria-label="Order status" value={t.filters.status} onChange={(e) => t.setFilter("status", e.target.value)} className="w-44"><option value="">All statuses</option>{ORDER_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select>
          <Select aria-label="Payment status" value={t.filters.paymentStatus} onChange={(e) => t.setFilter("paymentStatus", e.target.value)} className="w-44"><option value="">All payments</option>{PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select>
          <DateRangePicker value={range} onChange={(r) => { setRange(r); const i = rangeToIso(r); t.setFilter("dateFrom", i.from ?? ""); t.setFilter("dateTo", i.to ?? ""); }} />
        </>} />
    </>
  );
}
