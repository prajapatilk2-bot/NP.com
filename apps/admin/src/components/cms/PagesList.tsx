"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Filter, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { usePaged } from "@/hooks/usePaged";
import { deletePage, listPages } from "@/lib/api/cms";
import { formatDateTime } from "@/lib/format";
import type { CmsPage } from "@/types/api";

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "All statuses" },
  { value: "DRAFT", label: "Draft" },
  { value: "PUBLISHED", label: "Published" },
  { value: "SCHEDULED", label: "Scheduled" },
  { value: "ARCHIVED", label: "Archived" },
];

export function PagesList() {
  const { addToast } = useToast();
  const [toDelete, setToDelete] = useState<CmsPage | null>(null);
  const t = usePaged<CmsPage, { status?: string }>("cms-pages", (q) => listPages({ page: q.page, limit: q.limit, search: q.search, status: q.status }), { status: undefined });
  const columns: ColumnDef<CmsPage>[] = [
    { header: "Title", accessorKey: "title", cell: ({ row }) => <Link href={`/cms/pages/${row.original.id}/edit`} className="font-semibold text-secondary hover:text-primary">{row.original.title}</Link> },
    { header: "Slug", accessorKey: "slug", cell: ({ row }) => <span className="font-mono text-xs">/{row.original.slug}</span> },
    { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} label={row.original.status} /> },
    { header: "Published", id: "published", cell: ({ row }) => <StatusBadge status={row.original.isPublished ? "ACTIVE" : "INACTIVE"} label={row.original.isPublished ? "Published" : "Draft"} /> },
    { header: "Homepage", id: "homepage", cell: ({ row }) => row.original.isHomepage ? <span className="text-xs font-medium bg-amber-100 text-amber-800 px-2 py-1 rounded">Homepage</span> : <span className="text-xs text-zinc-400">-</span> },
    { header: "Updated", accessorKey: "updatedAt", cell: ({ row }) => formatDateTime(row.original.updatedAt) },
    { header: "", id: "actions", enableSorting: false, cell: ({ row }) => <RequireRole role={WRITE_ROLES}><div className="flex justify-end gap-1"><Button asChild variant="ghost" size="icon"><Link href={`/cms/pages/${row.original.id}/edit`} aria-label={`Edit ${row.original.title}`}><Pencil className="h-4 w-4" /></Link></Button><Button variant="ghost" size="icon" aria-label={`Delete ${row.original.title}`} onClick={() => setToDelete(row.original)}><Trash2 className="h-4 w-4 text-error" /></Button></div></RequireRole> },
  ];
  return (
    <>
      <PageHeader title="CMS Pages" actions={
        <div className="flex items-center gap-2">
          <RequireRole role={WRITE_ROLES}><Button asChild><Link href="/cms/pages/new"><Plus className="h-4 w-4" /> Add Page</Link></Button></RequireRole>
          <div className="flex-shrink-0">
            <label className="block text-xs font-semibold text-zinc-500 uppercase mb-1">Status</label>
            <select
              value={t.filters.status ?? ""}
              onChange={(e) => t.setFilter("status", e.target.value || undefined)}
              className="input input-sm w-32"
            >
              {STATUS_FILTERS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
        </div>
      } />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(p) => p.id} pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }} search={{ value: t.search, onChange: t.setSearch, placeholder: "Search pages…" }} emptyTitle="No pages yet" />
      <ConfirmDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)} destructive title="Delete page?" confirmLabel="Delete" description={<>“{toDelete?.title}” will be removed from the storefront.</>}
        onConfirm={async () => { const r = await deletePage(toDelete!.id); if (r.error) addToast(r.error.message, "error"); else { addToast("Page deleted", "success"); await t.mutate(); } }} />
    </>
  );
}
