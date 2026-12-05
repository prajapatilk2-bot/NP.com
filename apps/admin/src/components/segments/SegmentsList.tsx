"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { AutoManagedBadge } from "@/components/segments/AutoManagedBadge";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { deleteSegment, listSegments, type Segment } from "@/lib/api/segments";
import { formatDateTime } from "@/lib/format";

export function SegmentsList() {
  const { addToast } = useToast();
  const { data, error, isLoading, mutate } = useSWR("segments", () => unwrap(listSegments()), { revalidateOnFocus: false });
  const [del, setDel] = useState<Segment | null>(null);

  const columns: ColumnDef<Segment>[] = [
    { header: "Name", accessorKey: "name", cell: ({ row }) => <span className="flex items-center gap-2"><Link href={`/segments/${row.original.id}`} className="font-semibold text-secondary hover:text-primary">{row.original.name}</Link>{row.original.isAutoManaged && <AutoManagedBadge />}</span> },
    { header: "Description", accessorKey: "description", cell: ({ row }) => <span className="block max-w-xs truncate text-zinc-500">{row.original.description ?? "—"}</span> },
    { header: "Members", accessorKey: "memberCount" },
    { header: "Last sync", id: "lastSync", accessorFn: (s) => s.lastSyncAt ?? "", cell: ({ row }) => (row.original.lastSyncAt ? formatDateTime(row.original.lastSyncAt) : <span className="text-zinc-400">Never evaluated</span>) },
    { header: "Status", id: "status", accessorFn: (s) => (s.isActive ? "ACTIVE" : "INACTIVE"), cell: ({ row }) => <StatusBadge status={row.original.isActive ? "ACTIVE" : "INACTIVE"} /> },
    { header: "", id: "actions", enableSorting: false, cell: ({ row }) => (
      <div className="flex justify-end gap-1">
        <Button asChild variant="ghost" size="sm"><Link href={`/segments/${row.original.id}`}>View</Link></Button>
        {!row.original.isAutoManaged && <RequireRole role={["ADMIN", "MANAGER"]}>
          <Button asChild variant="ghost" size="sm"><Link href={`/segments/${row.original.id}/edit`}>Edit</Link></Button>
          <Button variant="ghost" size="sm" className="text-error" onClick={() => setDel(row.original)}>Delete</Button>
        </RequireRole>}
      </div>
    ) },
  ];

  return (
    <>
      <PageHeader title="Segments" subtitle="Audiences built from order history, browsing and consent" actions={<RequireRole role={["ADMIN", "MANAGER"]}><Button asChild><Link href="/segments/new"><Plus className="h-4 w-4" aria-hidden /> Create segment</Link></Button></RequireRole>} />
      <DataTable columns={columns} data={data ?? []} loading={isLoading} error={error ? (error as Error).message : null} getRowId={(s) => s.id} emptyTitle="No segments yet" emptyText="Create a segment, then evaluate it to see who matches." />
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} destructive title="Delete segment?" confirmLabel="Delete"
        description={<>“{del?.name}” will be hidden and stop being evaluated. Its membership history is kept.</>}
        onConfirm={async () => { if (!del) return; const r = await deleteSegment(del.id); if (r.error) { addToast(r.error.message, "error"); return; } addToast("Segment deleted", "success"); await mutate(); }} />
    </>
  );
}
