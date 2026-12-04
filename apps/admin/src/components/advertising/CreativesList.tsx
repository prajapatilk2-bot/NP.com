"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Image as ImageIcon, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/context/ToastContext";
import { usePaged } from "@/hooks/usePaged";
import { archiveCreative, CREATIVE_STATUSES, CREATIVE_TYPES, listCreatives, PLATFORMS, type Creative } from "@/lib/api/advertising";
import { statusLabel } from "@/lib/format";
import { ctrText, PlatformIcons, platformLabel, StatusBadge, TypeBadge } from "./shared";

export function CreativesList() {
  const { addToast } = useToast();
  const t = usePaged("ad-creatives", listCreatives, { status: "", type: "", platform: "" });
  const [del, setDel] = useState<Creative | null>(null);

  const columns: ColumnDef<Creative>[] = [
    { header: "", id: "thumb", enableSorting: false, cell: ({ row }) => {
      const src = row.original.thumbnailUrl ?? row.original.imageUrl;
      // eslint-disable-next-line @next/next/no-img-element
      return src ? <img src={src} alt="" className="h-10 w-10 rounded object-cover" /> : <span className="flex h-10 w-10 items-center justify-center rounded bg-zinc-100 text-zinc-400"><ImageIcon className="h-4 w-4" aria-hidden /></span>;
    } },
    { header: "Name", accessorKey: "name", cell: ({ row }) => <Link href={`/advertising/library/${row.original.id}/edit`} className="font-semibold text-secondary hover:text-primary">{row.original.name}</Link> },
    { header: "Type", accessorKey: "type", cell: ({ row }) => <TypeBadge type={row.original.type} /> },
    { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { header: "Product", id: "product", accessorFn: (c) => c.product?.name ?? "", cell: ({ row }) => row.original.product?.name ?? <span className="text-zinc-400">—</span> },
    { header: "Platforms", id: "platforms", enableSorting: false, cell: ({ row }) => <PlatformIcons platforms={row.original.platforms} /> },
    { header: "Impressions", accessorKey: "impressions", cell: ({ row }) => row.original.impressions.toLocaleString("en-IN") },
    { header: "CTR", id: "ctr", accessorFn: (c) => (c.performance.hasData ? c.performance.ctr : -1), cell: ({ row }) => <span className={row.original.performance.hasData ? "" : "text-zinc-400"}>{ctrText(row.original.performance)}</span> },
    { header: "Priority", accessorKey: "priority" },
    { header: "", id: "actions", enableSorting: false, cell: ({ row }) => (
      <div className="flex justify-end gap-1">
        <RequireRole role={["ADMIN", "MANAGER"]}>
          <Button asChild variant="ghost" size="sm"><Link href={`/advertising/library/${row.original.id}/edit`}>Edit</Link></Button>
          {row.original.status !== "ARCHIVED" && <Button variant="ghost" size="sm" className="text-error" onClick={() => setDel(row.original)}>Archive</Button>}
        </RequireRole>
      </div>
    ) },
  ];

  const toolbar = (
    <div className="flex flex-wrap gap-2">
      <div className="w-40"><Select aria-label="Status" value={t.filters.status} onChange={(e) => t.setFilter("status", e.target.value)}><option value="">All statuses</option>{CREATIVE_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select></div>
      <div className="w-40"><Select aria-label="Type" value={t.filters.type} onChange={(e) => t.setFilter("type", e.target.value)}><option value="">All types</option>{CREATIVE_TYPES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select></div>
      <div className="w-40"><Select aria-label="Platform" value={t.filters.platform} onChange={(e) => t.setFilter("platform", e.target.value)}><option value="">All platforms</option>{PLATFORMS.map((p) => <option key={p} value={p}>{platformLabel(p)}</option>)}</Select></div>
    </div>
  );

  return (
    <>
      <PageHeader title="Ad Library" subtitle="Creatives that campaigns can run. Performance only appears once real impressions are recorded." actions={<RequireRole role={["ADMIN", "MANAGER"]}><Button asChild><Link href="/advertising/library/new"><Plus className="h-4 w-4" aria-hidden /> Create Creative</Link></Button></RequireRole>} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(c) => c.id} search={{ value: t.search, onChange: t.setSearch, placeholder: "Search creatives…" }} toolbar={toolbar}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }} emptyTitle="No creatives yet" emptyText="Create your first creative to use it in a campaign." />
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} destructive title="Archive creative?" confirmLabel="Archive"
        description={<>“{del?.name}” will be archived and deactivated, so it stops being served. Its history and attributed conversions are kept.</>}
        onConfirm={async () => { if (!del) return; const r = await archiveCreative(del.id); if (r.error) { addToast(r.error.message, "error"); return; } addToast("Creative archived", "success"); await t.mutate(); }} />
    </>
  );
}
