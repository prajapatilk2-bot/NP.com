"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Trash2 } from "lucide-react";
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
import { deleteContactMessage, listContactMessages } from "@/lib/api/cms";
import { formatDateTime } from "@/lib/format";

export function ContactMessagesList() {
  const { addToast } = useToast();
  const [toDelete, setToDelete] = useState<string | null>(null);
  const t = usePaged<{ id: string; name: string; email: string; message: string; isRead: boolean; createdAt: string }, { isRead?: string }>(
    "cms-contact-messages",
    (q) => listContactMessages({ page: q.page, limit: q.limit, search: q.search, isRead: q.isRead }),
    { isRead: undefined },
  );
  const columns: ColumnDef<{ id: string; name: string; email: string; message: string; isRead: boolean; createdAt: string }>[] = [
    { header: "Name", accessorKey: "name", cell: ({ row }) => <span className="font-medium text-zinc-800">{row.original.name}</span> },
    { header: "Email", accessorKey: "email", cell: ({ row }) => <a href={`mailto:${row.original.email}`} className="text-primary hover:underline text-sm">{row.original.email}</a> },
    { header: "Message", accessorKey: "message", cell: ({ row }) => <span className="text-sm text-zinc-600 line-clamp-2">{row.original.message}</span> },
    { header: "Read", accessorKey: "isRead", cell: ({ row }) => <StatusBadge status={row.original.isRead ? "ACTIVE" : "INACTIVE"} label={row.original.isRead ? "Read" : "Unread"} /> },
    { header: "Received", accessorKey: "createdAt", cell: ({ row }) => formatDateTime(row.original.createdAt) },
    { header: "", id: "actions", enableSorting: false, cell: ({ row }) => <RequireRole role={WRITE_ROLES}><div className="flex justify-end gap-1">
      <Button variant="ghost" size="icon" aria-label="Delete" onClick={() => setToDelete(row.original.id)}><Trash2 className="h-4 w-4 text-error" /></Button>
    </div></RequireRole> },
  ];
  return (
    <>
      <PageHeader title="Contact form submissions" actions={<RequireRole role={WRITE_ROLES}><div className="flex items-center gap-2">
        <label className="block text-xs font-semibold text-zinc-500 uppercase mb-1">Read</label>
        <select
          value={t.filters.isRead ?? ""}
          onChange={(e) => t.setFilter("isRead", e.target.value || undefined)}
          className="input input-sm w-32"
        >
          <option value="">All</option>
          <option value="true">Read</option>
          <option value="false">Unread</option>
        </select>
      </div></RequireRole>} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(p) => p.id} pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }} search={{ value: t.search, onChange: t.setSearch, placeholder: "Search by name or email…" }} emptyTitle="No contact submissions yet" />
      <ConfirmDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)} destructive title="Delete submission?" confirmLabel="Delete" description={<>This contact message will be removed permanently.</>}
        onConfirm={async () => { const r = await deleteContactMessage(toDelete!); if (r.error) addToast(r.error.message, "error"); else { addToast("Submission deleted", "success"); await t.mutate(); } }} />
    </>
  );
}
