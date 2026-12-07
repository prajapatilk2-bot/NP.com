"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { usePaged } from "@/hooks/usePaged";
import { deletePromo, listPromos, updatePromo, type PromoKind, type PromoRow, type PromoStatus } from "@/lib/api/promotions";
import { dateRange, PromoStatusBadge } from "./shared";

/** Shared list page for flash sales / BOGO / bundles / auto-discounts: name, status badge, date range, quick toggle, edit, delete. */
export function PromoListView<T extends PromoRow>({ kind, title, singular, subtitle, extra, deleteNote }: {
  kind: PromoKind; title: string; singular: string; subtitle?: string; extra?: ColumnDef<T>[]; deleteNote?: ReactNode;
}) {
  const { addToast } = useToast();
  const [toDelete, setToDelete] = useState<T | null>(null);
  const t = usePaged<T, { status?: PromoStatus }>(`promo-${kind}`, (q) => listPromos<T>(kind, { page: q.page, limit: q.limit, search: q.search, status: q.status }), {});

  const toggle = async (row: T, isActive: boolean) => {
    const r = await updatePromo(kind, row.id, { isActive });
    if (r.error) addToast(r.error.message, "error"); else { addToast(isActive ? `${singular} activated` : `${singular} deactivated`, "success"); await t.mutate(); }
  };
  const columns: ColumnDef<T>[] = [
    { header: "Name", accessorKey: "name", cell: ({ row }) => <Link href={`/promotions/${kind}/${row.original.id}`} className="font-semibold text-secondary hover:underline">{row.original.name}</Link> },
    { header: "Status", id: "status", cell: ({ row }) => <PromoStatusBadge status={row.original.status} /> },
    ...(extra ?? []),
    { header: "Dates", id: "dates", cell: ({ row }) => <span className="whitespace-nowrap text-zinc-600">{dateRange(row.original.startsAt, row.original.endsAt)}</span> },
    { header: "Enabled", id: "toggle", enableSorting: false, cell: ({ row }) => <RequireRole role={WRITE_ROLES} fallback={<span className="text-xs text-zinc-500">{row.original.isActive ? "On" : "Off"}</span>}><Switch checked={row.original.isActive} onCheckedChange={(v) => void toggle(row.original, v)} /></RequireRole> },
    { header: "", id: "actions", enableSorting: false, cell: ({ row }) => (
      <RequireRole role={WRITE_ROLES}>
        <div className="flex items-center justify-end gap-1">
          <Button asChild variant="ghost" size="icon" aria-label={`Edit ${row.original.name}`}><Link href={`/promotions/${kind}/${row.original.id}`}><Pencil className="h-4 w-4" /></Link></Button>
          <Button variant="ghost" size="icon" aria-label={`Delete ${row.original.name}`} onClick={() => setToDelete(row.original)}><Trash2 className="h-4 w-4 text-error" /></Button>
        </div>
      </RequireRole>) },
  ];
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} actions={<RequireRole role={WRITE_ROLES}><Button asChild><Link href={`/promotions/${kind}/new`}><Plus className="h-4 w-4" /> New {singular}</Link></Button></RequireRole>} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(r) => r.id}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        search={{ value: t.search, onChange: t.setSearch, placeholder: `Search ${title.toLowerCase()}…` }}
        toolbar={<Select aria-label="Filter by status" value={t.filters.status ?? ""} onChange={(e) => t.setFilter("status", (e.target.value || undefined) as PromoStatus | undefined)} className="w-40"><option value="">All statuses</option><option value="active">Active</option><option value="upcoming">Scheduled</option><option value="ended">Ended</option><option value="inactive">Inactive</option></Select>}
        emptyTitle={`No ${title.toLowerCase()} yet`} />
      <ConfirmDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)} destructive title={`Delete ${singular.toLowerCase()}?`} confirmLabel="Delete"
        description={<>{deleteNote ?? <>It stops applying immediately; existing orders keep their discounts.</>} <b>{toDelete?.name}</b></>}
        onConfirm={async () => { const r = await deletePromo(kind, toDelete!.id); if (r.error) addToast(r.error.message, "error"); else { addToast(`${singular} deleted`, "success"); await t.mutate(); } }} />
    </>
  );
}
