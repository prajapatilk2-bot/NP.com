"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Eye, Moon, Percent, Plus, Zap } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { usePaged } from "@/hooks/usePaged";
import { deleteAd, listAds, setAdStatus, type AdStatus, type SleepingAd } from "@/lib/api/marketing";

const ctr = (a: SleepingAd) => (a.impressions ? `${((a.clicks / a.impressions) * 100).toFixed(2)}%` : "—");

export function SleepingAdsView() {
  const { addToast } = useToast();
  const t = usePaged("sleeping-ads", (q) => listAds({ page: q.page, limit: q.limit, status: q.status || undefined, adType: q.adType || undefined }), { status: "", adType: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [del, setDel] = useState<SleepingAd | null>(null);

  const status = async (a: SleepingAd, s: AdStatus) => {
    setBusy(a.id);
    const r = await setAdStatus(a.id, s);
    setBusy(null);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast(`Ad ${s.toLowerCase()}`, "success");
    await t.mutate();
    void globalMutate("sleeping-ads-stats");
  };

  const cols: ColumnDef<SleepingAd>[] = [
    { header: "Name", accessorKey: "name", cell: ({ row }) => <Link href={`/sleeping-ads/${row.original.id}`} className="font-medium text-primary hover:underline">{row.original.name}</Link> },
    { header: "Type", accessorKey: "adType", cell: ({ row }) => <StatusBadge status="INACTIVE" label={row.original.adType} /> },
    { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { header: "Placements", id: "placements", enableSorting: false, cell: ({ row }) => <div className="flex max-w-[16rem] flex-wrap gap-1">{row.original.placements.map((p) => <span key={p} className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-600">{p}</span>)}</div> },
    { header: "Impressions", accessorKey: "impressions" },
    { header: "Clicks", accessorKey: "clicks" },
    { header: "CTR", id: "ctr", cell: ({ row }) => ctr(row.original) },
    {
      id: "actions", header: "Actions", enableSorting: false,
      cell: ({ row }) => (
        <RequireRole role={WRITE_ROLES}>
          <div className="flex flex-wrap gap-1.5">
            {row.original.status !== "ACTIVE" ? <Button size="sm" disabled={!!busy} loading={busy === row.original.id} onClick={() => void status(row.original, "ACTIVE")}>Activate</Button>
              : <Button size="sm" variant="outline" disabled={!!busy} loading={busy === row.original.id} onClick={() => void status(row.original, "PAUSED")}>Pause</Button>}
            <Button asChild size="sm" variant="outline"><Link href={`/sleeping-ads/${row.original.id}`}>Edit</Link></Button>
            <Button size="sm" variant="danger" disabled={!!busy} onClick={() => setDel(row.original)}>Delete</Button>
          </div>
        </RequireRole>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Sleeping Ads" subtitle="On-site ads that wait quietly and wake up for the right visitor, page and moment."
        actions={<RequireRole role={WRITE_ROLES}><Button asChild><Link href="/sleeping-ads/new"><Plus className="h-4 w-4" aria-hidden /> New Ad</Link></Button></RequireRole>} />
      <AdStats />
      <DataTable columns={cols} data={t.rows} loading={t.loading} error={t.error} getRowId={(r) => r.id}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        toolbar={<>
          <Select aria-label="Status" value={t.filters.status} onChange={(e) => t.setFilter("status", e.target.value)}><option value="">All statuses</option>{["SLEEPING", "ACTIVE", "PAUSED", "ARCHIVED"].map((s) => <option key={s} value={s}>{s}</option>)}</Select>
          <Select aria-label="Type" value={t.filters.adType} onChange={(e) => t.setFilter("adType", e.target.value)}><option value="">All types</option>{["BANNER", "POPUP", "SIDEBAR"].map((s) => <option key={s} value={s}>{s}</option>)}</Select>
        </>}
        emptyTitle="No sleeping ads yet" emptyText="Create an ad to show personalised banners and pop-ups on your storefront." />
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Delete this ad?" destructive confirmLabel="Delete" description="The ad and its stats are removed permanently."
        onConfirm={async () => { if (del) { const r = await deleteAd(del.id); if (r.error) addToast(r.error.message, "error"); else { addToast("Ad deleted", "success"); await t.mutate(); } } setDel(null); }} />
    </div>
  );
}

function AdStats() {
  // The summary covers all ads (not just the filtered page), so it has its own fetch.
  const { data, isLoading } = useSWR("sleeping-ads-stats", async () => (await listAds({ limit: 1 })).data?.stats ?? null, { revalidateOnFocus: false, refreshInterval: 60_000 });
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <StatCard icon={Moon} label="Total ads" value={data?.total ?? 0} loading={isLoading} />
      <StatCard icon={Zap} label="Active" value={data?.active ?? 0} loading={isLoading} />
      <StatCard icon={Moon} label="Sleeping" value={data?.sleeping ?? 0} loading={isLoading} />
      <StatCard icon={Eye} label="Impressions" value={(data?.impressions ?? 0).toLocaleString("en-IN")} loading={isLoading} />
      <StatCard icon={Percent} label="Avg CTR" value={`${data?.avgCtr ?? 0}%`} loading={isLoading} />
    </div>
  );
}
