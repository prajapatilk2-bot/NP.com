"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { DataTable } from "@/components/ui/DataTable";
import { DateRangePicker, emptyRange, rangeToIso, type DateRange } from "@/components/ui/DateRangePicker";
import { Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { ADMIN_ROLES } from "@/hooks/useAdminRole";
import { usePaged } from "@/hooks/usePaged";
import { unwrap } from "@/lib/api/client";
import { getAuditFilters, getAuditLogs } from "@/lib/api/settings";
import { formatDateTime, fullName } from "@/lib/format";
import type { AuditLog } from "@/types/api";

const Json = ({ label, v }: { label: string; v: unknown }) => (
  <div className="min-w-0 flex-1"><p className="mb-1 text-xs font-semibold uppercase text-zinc-500">{label}</p>
    <pre className="max-h-64 overflow-auto rounded-lg bg-secondary p-3 text-xs text-zinc-100">{v == null ? "—" : JSON.stringify(v, null, 2)}</pre></div>
);

const columns: ColumnDef<AuditLog>[] = [
  { header: "Admin", id: "admin", accessorFn: (l) => l.adminUser?.email ?? "System", cell: ({ row }) => row.original.adminUser ? <span title={row.original.adminUser.email}>{fullName(row.original.adminUser)}</span> : "System" },
  { header: "Action", accessorKey: "action", cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.action}</span> },
  { header: "Entity", accessorKey: "entity" },
  { header: "Entity ID", id: "entityId", accessorFn: (l) => l.entityId ?? "", cell: ({ row }) => <span className="font-mono text-xs">{row.original.entityId ?? "—"}</span> },
  { header: "IP", id: "ip", accessorFn: (l) => l.ipAddress ?? "—" },
  { header: "Time", accessorKey: "createdAt", cell: ({ row }) => formatDateTime(row.original.createdAt) },
];

function Logs() {
  const [range, setRange] = useState<DateRange>(emptyRange);
  const filters = useSWR("audit-filters", () => unwrap(getAuditFilters()), { revalidateOnFocus: false });
  const t = usePaged<AuditLog, { adminUserId: string; entity: string; dateFrom: string; dateTo: string }>("audit", (q) => getAuditLogs({ page: q.page, limit: q.limit, adminUserId: q.adminUserId || undefined, entity: q.entity || undefined, dateFrom: q.dateFrom || undefined, dateTo: q.dateTo || undefined }), { adminUserId: "", entity: "", dateFrom: "", dateTo: "" });
  return (
    <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(l) => l.id} pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }} emptyTitle="No audit entries"
      renderExpanded={(l) => <div className="flex flex-col gap-4 md:flex-row"><Json label="Before" v={l.before} /><Json label="After" v={l.after} /></div>}
      toolbar={<>
        <Select aria-label="Admin user" value={t.filters.adminUserId} onChange={(e) => t.setFilter("adminUserId", e.target.value)} className="w-52"><option value="">All admins</option>{(filters.data?.admins ?? []).map((a) => <option key={a.id} value={a.id}>{fullName(a) || a.email}</option>)}</Select>
        <Select aria-label="Entity" value={t.filters.entity} onChange={(e) => t.setFilter("entity", e.target.value)} className="w-44"><option value="">All entities</option>{(filters.data?.entities ?? []).map((e) => <option key={e} value={e}>{e}</option>)}</Select>
        <DateRangePicker value={range} onChange={(r) => { setRange(r); const i = rangeToIso(r); t.setFilter("dateFrom", i.from ?? ""); t.setFilter("dateTo", i.to ?? ""); }} />
      </>} />
  );
}

export function AuditLogsView() {
  return (
    <>
      <PageHeader title="Audit Logs" subtitle="Read-only record of admin actions" />
      <RequireRole role={ADMIN_ROLES} fallback={<p className="text-zinc-500">You don&apos;t have access to Audit Logs.</p>}><Logs /></RequireRole>
    </>
  );
}
