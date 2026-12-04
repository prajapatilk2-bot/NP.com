"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import Link from "next/link";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { usePaged } from "@/hooks/usePaged";
import { CAMPAIGN_STATUSES, listCampaigns, OBJECTIVES, type Campaign } from "@/lib/api/advertising";
import { statusLabel } from "@/lib/format";
import { budgetText, PlatformIcons, roasText, StatusBadge, TypeBadge } from "./shared";

export function CampaignsList() {
  const t = usePaged("ad-campaigns", listCampaigns, { status: "", objective: "" });
  const columns: ColumnDef<Campaign>[] = [
    { header: "Name", accessorKey: "name", cell: ({ row }) => <Link href={`/advertising/campaigns/${row.original.id}`} className="font-semibold text-secondary hover:text-primary">{row.original.name}</Link> },
    { header: "Objective", accessorKey: "objective", cell: ({ row }) => <TypeBadge type={row.original.objective} /> },
    { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { header: "Platforms", id: "platforms", enableSorting: false, cell: ({ row }) => <PlatformIcons platforms={row.original.platforms} /> },
    { header: "Segment", id: "segment", accessorFn: (c) => c.segment?.name ?? "", cell: ({ row }) => row.original.segment?.name ?? <span className="text-zinc-400">Everyone</span> },
    { header: "Budget", id: "budget", accessorFn: (c) => Number(c.totalBudget ?? 0), cell: ({ row }) => budgetText(row.original.totalBudget) },
    { header: "Impressions", accessorKey: "impressions", cell: ({ row }) => row.original.impressions.toLocaleString("en-IN") },
    { header: "Conversions", accessorKey: "conversions" },
    { header: "ROAS", id: "roas", accessorFn: (c) => c.performance.roas ?? -1, cell: ({ row }) => <span className={row.original.performance.roas == null ? "text-zinc-400" : ""}>{roasText(row.original.performance)}</span> },
    { header: "", id: "actions", enableSorting: false, cell: ({ row }) => (
      <div className="flex justify-end gap-1">
        <Button asChild variant="ghost" size="sm"><Link href={`/advertising/campaigns/${row.original.id}`}>View</Link></Button>
        <RequireRole role={["ADMIN", "MANAGER"]}><Button asChild variant="ghost" size="sm"><Link href={`/advertising/campaigns/${row.original.id}/edit`}>Edit</Link></Button></RequireRole>
      </div>
    ) },
  ];
  const toolbar = (
    <div className="flex flex-wrap gap-2">
      <div className="w-44"><Select aria-label="Status" value={t.filters.status} onChange={(e) => t.setFilter("status", e.target.value)}><option value="">All statuses</option>{CAMPAIGN_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select></div>
      <div className="w-48"><Select aria-label="Objective" value={t.filters.objective} onChange={(e) => t.setFilter("objective", e.target.value)}><option value="">All objectives</option>{OBJECTIVES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select></div>
    </div>
  );
  return (
    <>
      <PageHeader title="Campaigns" subtitle="Audience + creatives + budget + attribution settings" actions={<RequireRole role={["ADMIN", "MANAGER"]}><Button asChild><Link href="/advertising/campaigns/new"><Plus className="h-4 w-4" aria-hidden /> Create campaign</Link></Button></RequireRole>} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(c) => c.id} search={{ value: t.search, onChange: t.setSearch, placeholder: "Search campaigns…" }} toolbar={toolbar}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }} emptyTitle="No campaigns yet" emptyText="Create a campaign to target a segment with creatives from your library." />
    </>
  );
}
