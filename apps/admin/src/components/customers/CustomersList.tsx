"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ChurnBadge } from "@/components/ui/ChurnBadge";
import { Select } from "@/components/ui/FormField";
import { RFM_SEGMENT_NAMES } from "@/lib/api/predictive";
import { DataTable } from "@/components/ui/DataTable";
import { DateRangePicker, emptyRange, rangeToIso, type DateRange } from "@/components/ui/DateRangePicker";
import { ExportButton } from "@/components/ui/ExportButton";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { usePaged } from "@/hooks/usePaged";
import { listCustomers } from "@/lib/api/customers";
import { formatDate, formatINR, fullName } from "@/lib/format";
import type { CustomerRow } from "@/types/api";

// TODO(API): the customers list does not return lifetime value; it is shown on the customer detail page instead.
export function CustomersList() {
  const [range, setRange] = useState<DateRange>(emptyRange);
  const initialSegment = useSearchParams().get("rfmSegment") ?? ""; // linked from Analytics → Predictive
  const t = usePaged<CustomerRow, { createdFrom: string; createdTo: string; rfmSegment: string }>("customers", (q) => listCustomers({ page: q.page, limit: q.limit, search: q.search, createdFrom: q.createdFrom || undefined, createdTo: q.createdTo || undefined, rfmSegment: q.rfmSegment || undefined }), { createdFrom: "", createdTo: "", rfmSegment: (RFM_SEGMENT_NAMES as readonly string[]).includes(initialSegment) ? initialSegment : "" });
  const columns: ColumnDef<CustomerRow>[] = [
    { header: "Name", id: "name", accessorFn: fullName, cell: ({ row }) => <Link href={`/customers/${row.original.id}`} className="font-semibold text-primary hover:underline">{fullName(row.original) || "—"}</Link> },
    { header: "Email", accessorKey: "email" },
    { header: "Phone", id: "phone", accessorFn: (c) => c.phone ?? "—" },
    { header: "Orders", id: "orders", accessorFn: (c) => c._count.orders },
    { header: "Segment", id: "rfmSegment", accessorFn: (c) => c.rfmSegment ?? "", cell: ({ row }) => (row.original.rfmSegment ? <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-semibold text-zinc-700">{row.original.rfmSegment}</span> : <span className="text-zinc-400">—</span>) },
    { header: "Churn", id: "churnScore", accessorFn: (c) => c.churnScore ?? -1, cell: ({ row }) => <ChurnBadge score={row.original.churnScore} /> },
    { header: "Predicted LTV", id: "predictedLtv", accessorFn: (c) => c.predictedLtv ?? -1, cell: ({ row }) => (row.original.predictedLtv == null ? <span className="text-zinc-400">—</span> : formatINR(row.original.predictedLtv)) },
    { header: "Joined", accessorKey: "createdAt", cell: ({ row }) => formatDate(row.original.createdAt) },
    { header: "Status", id: "status", cell: ({ row }) => <StatusBadge status={row.original.isActive ? "ACTIVE" : "INACTIVE"} /> },
  ];
  return (
    <>
      <PageHeader title="Customers" actions={<ExportButton rows={t.rows} filename="customers" columns={[{ header: "Name", value: fullName }, { header: "Email", value: (c) => c.email }, { header: "Phone", value: (c) => c.phone }, { header: "Orders", value: (c) => c._count.orders }, { header: "Segment", value: (c) => c.rfmSegment }, { header: "Churn score", value: (c) => c.churnScore }, { header: "Predicted LTV", value: (c) => c.predictedLtv }, { header: "Joined", value: (c) => c.createdAt }, { header: "Active", value: (c) => (c.isActive ? "yes" : "no") }]} />} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(c) => c.id}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        search={{ value: t.search, onChange: t.setSearch, placeholder: "Name, email or phone…" }} emptyTitle="No customers found"
        toolbar={<div className="flex flex-wrap items-center gap-2"><div className="w-48"><Select aria-label="Filter by RFM segment" value={t.filters.rfmSegment} onChange={(e) => t.setFilter("rfmSegment", e.target.value)}><option value="">All segments</option>{RFM_SEGMENT_NAMES.map((s) => <option key={s} value={s}>{s}</option>)}</Select></div><DateRangePicker value={range} onChange={(r) => { setRange(r); const i = rangeToIso(r); t.setFilter("createdFrom", i.from ?? ""); t.setFilter("createdTo", i.to ?? ""); }} /></div>} />
    </>
  );
}
