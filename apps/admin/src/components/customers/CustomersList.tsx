"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useState } from "react";
import { DataTable } from "@/components/ui/DataTable";
import { DateRangePicker, emptyRange, rangeToIso, type DateRange } from "@/components/ui/DateRangePicker";
import { ExportButton } from "@/components/ui/ExportButton";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { usePaged } from "@/hooks/usePaged";
import { listCustomers } from "@/lib/api/customers";
import { formatDate, fullName } from "@/lib/format";
import type { CustomerRow } from "@/types/api";

// TODO(API): the customers list does not return lifetime value; it is shown on the customer detail page instead.
export function CustomersList() {
  const [range, setRange] = useState<DateRange>(emptyRange);
  const t = usePaged<CustomerRow, { createdFrom: string; createdTo: string }>("customers", (q) => listCustomers({ page: q.page, limit: q.limit, search: q.search, createdFrom: q.createdFrom || undefined, createdTo: q.createdTo || undefined }), { createdFrom: "", createdTo: "" });
  const columns: ColumnDef<CustomerRow>[] = [
    { header: "Name", id: "name", accessorFn: fullName, cell: ({ row }) => <Link href={`/customers/${row.original.id}`} className="font-semibold text-primary hover:underline">{fullName(row.original) || "—"}</Link> },
    { header: "Email", accessorKey: "email" },
    { header: "Phone", id: "phone", accessorFn: (c) => c.phone ?? "—" },
    { header: "Orders", id: "orders", accessorFn: (c) => c._count.orders },
    { header: "Joined", accessorKey: "createdAt", cell: ({ row }) => formatDate(row.original.createdAt) },
    { header: "Status", id: "status", cell: ({ row }) => <StatusBadge status={row.original.isActive ? "ACTIVE" : "INACTIVE"} /> },
  ];
  return (
    <>
      <PageHeader title="Customers" actions={<ExportButton rows={t.rows} filename="customers" columns={[{ header: "Name", value: fullName }, { header: "Email", value: (c) => c.email }, { header: "Phone", value: (c) => c.phone }, { header: "Orders", value: (c) => c._count.orders }, { header: "Joined", value: (c) => c.createdAt }, { header: "Active", value: (c) => (c.isActive ? "yes" : "no") }]} />} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(c) => c.id}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        search={{ value: t.search, onChange: t.setSearch, placeholder: "Name, email or phone…" }} emptyTitle="No customers found"
        toolbar={<DateRangePicker value={range} onChange={(r) => { setRange(r); const i = rangeToIso(r); t.setFilter("createdFrom", i.from ?? ""); t.setFilter("createdTo", i.to ?? ""); }} />} />
    </>
  );
}
