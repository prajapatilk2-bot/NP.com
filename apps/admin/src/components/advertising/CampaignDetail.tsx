"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { activateCampaign, excludeCustomer, getCampaign, getCampaignPerformance, listExclusions, listSyncLogs, pauseCampaign, syncSegment, type AdPlatform, type CampaignCreative, type Exclusion, type SyncLog } from "@/lib/api/advertising";
import { unwrap } from "@/lib/api/client";
import { formatDateTime, fullName, statusLabel } from "@/lib/format";
import { ctrText, PerformanceCards, PlatformIcons, platformLabel, roasText, StatusBadge, TypeBadge } from "./shared";

export function CampaignDetail({ id }: { id: string }) {
  const { addToast } = useToast();
  const camp = useSWR(["ad-campaign", id], () => unwrap(getCampaign(id)), { revalidateOnFocus: false });
  const perf = useSWR(["ad-campaign-perf", id], () => unwrap(getCampaignPerformance(id)), { revalidateOnFocus: false });
  const excl = useSWR(["ad-exclusions", id], () => unwrap(listExclusions(id)), { revalidateOnFocus: false });
  const [page, setPage] = useState(1);
  const segmentId = camp.data?.segmentId ?? null;
  const logs = useSWR(segmentId ? ["ad-sync-logs", segmentId, page] : null, () => unwrap(listSyncLogs(segmentId as string, { page, limit: 10 })), { revalidateOnFocus: false });

  const [toggle, setToggle] = useState(false);
  const [sync, setSync] = useState<AdPlatform | null>(null);
  const [exclude, setExclude] = useState({ open: false, customerId: "", anonymousId: "", reason: "manual" });

  if (camp.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-28 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (camp.error || !camp.data) return <p role="alert" className="text-error">{(camp.error as Error | undefined)?.message ?? "Campaign not found"}</p>;
  const c = camp.data;
  const live = c.status === "ACTIVE";
  const canToggle = live || c.status === "DRAFT" || c.status === "PAUSED" || c.status === "SCHEDULED";

  const creativeCols: ColumnDef<CampaignCreative>[] = [
    { header: "#", accessorKey: "sortOrder", cell: ({ row }) => row.original.sortOrder + 1 },
    { header: "Creative", accessorKey: "name", cell: ({ row }) => <Link href={`/advertising/library/${row.original.id}/edit`} className="font-semibold text-secondary hover:text-primary">{row.original.name}</Link> },
    { header: "Type", accessorKey: "type", cell: ({ row }) => <TypeBadge type={row.original.type} /> },
    { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { header: "Impressions", accessorKey: "impressions", cell: ({ row }) => row.original.impressions.toLocaleString("en-IN") },
    { header: "Clicks", accessorKey: "clicks" },
    { header: "CTR", id: "ctr", accessorFn: (x) => (x.performance.hasData ? x.performance.ctr : -1), cell: ({ row }) => <span className={row.original.performance.hasData ? "" : "text-zinc-400"}>{ctrText(row.original.performance)}</span> },
    { header: "Conversions", accessorKey: "conversions" },
    { header: "ROAS", id: "roas", enableSorting: false, cell: ({ row }) => <span className={row.original.performance.roas == null ? "text-zinc-400" : ""}>{roasText(row.original.performance)}</span> },
  ];
  const exclCols: ColumnDef<Exclusion>[] = [
    { header: "Who", id: "who", cell: ({ row }) => row.original.customer ? <Link href={`/customers/${row.original.customer.id}`} className="font-semibold text-secondary hover:text-primary">{fullName(row.original.customer)}<span className="block text-xs font-normal text-zinc-500">{row.original.customer.email}</span></Link> : <span className="font-mono text-xs">{row.original.anonymousId ?? "—"}</span> },
    { header: "Reason", accessorKey: "reason", cell: ({ row }) => statusLabel(row.original.reason ?? "—") },
    { header: "Added", accessorKey: "createdAt", cell: ({ row }) => formatDateTime(row.original.createdAt) },
    { header: "Expires", accessorKey: "expiresAt", cell: ({ row }) => (row.original.expiresAt ? formatDateTime(row.original.expiresAt) : "Never") },
  ];
  const logCols: ColumnDef<SyncLog>[] = [
    { header: "Platform", accessorKey: "platform", cell: ({ row }) => platformLabel(row.original.platform) },
    { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { header: "Members sent (hashed)", accessorKey: "memberCount" },
    { header: "Started", accessorKey: "startedAt", cell: ({ row }) => formatDateTime(row.original.startedAt) },
    { header: "Completed", accessorKey: "completedAt", cell: ({ row }) => (row.original.completedAt ? formatDateTime(row.original.completedAt) : "—") },
    { header: "Error", accessorKey: "errorMessage", cell: ({ row }) => <span className="text-error">{row.original.errorMessage ?? ""}</span> },
  ];

  return (
    <>
      <PageHeader title={c.name} subtitle={`${statusLabel(c.objective)} · ${c.segment?.name ?? "Everyone"}`}
        actions={<>
          <StatusBadge status={c.status} />
          <RequireRole role={["ADMIN", "MANAGER"]}>
            <Button asChild variant="outline"><Link href={`/advertising/campaigns/${id}/edit`}>Edit</Link></Button>
            {canToggle && <Button variant={live ? "outline" : "primary"} onClick={() => setToggle(true)}>{live ? "Pause" : c.status === "PAUSED" ? "Resume" : "Activate"}</Button>}
          </RequireRole>
        </>} />
      <div className="mb-3"><PlatformIcons platforms={c.platforms} /></div>
      <PerformanceCards perf={perf.data} loading={perf.isLoading} />
      {perf.data && <p className="mt-2 text-xs text-zinc-500">{perf.data.attributedOrders ?? 0} attributed order{perf.data.attributedOrders === 1 ? "" : "s"} · attribution: {statusLabel(c.attributionModel)}, {c.attributionWindowDays}-day window</p>}

      <Tabs defaultValue="creatives" className="mt-6">
        <TabsList><TabsTrigger value="creatives">Creatives</TabsTrigger><TabsTrigger value="exclusions">Exclusions</TabsTrigger><TabsTrigger value="sync">Sync</TabsTrigger></TabsList>
        <TabsContent value="creatives"><DataTable columns={creativeCols} data={c.creatives} getRowId={(x) => x.id} emptyTitle="No creatives attached" emptyText="Edit the campaign to attach creatives." /></TabsContent>
        <TabsContent value="exclusions">
          <div className="mb-3 flex justify-end"><RequireRole role={["ADMIN", "MANAGER"]}><Button variant="outline" onClick={() => setExclude({ open: true, customerId: "", anonymousId: "", reason: "manual" })}>Exclude customer</Button></RequireRole></div>
          <DataTable columns={exclCols} data={excl.data ?? []} loading={excl.isLoading} error={excl.error ? (excl.error as Error).message : null} getRowId={(x) => x.id} emptyTitle="No exclusions" emptyText="Customers who purchase are excluded automatically; add others manually." />
        </TabsContent>
        <TabsContent value="sync">
          {!segmentId ? <div className="card p-5 text-sm text-zinc-600">This campaign has no segment. Choose a segment in the Audience tab to sync it to an ad platform.</div> : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="max-w-xl text-xs text-zinc-500">Only SHA-256 hashes of consenting customers’ email and phone are prepared — raw contact details never leave the system. Meta uses a Custom Audience and Google uses Customer Match; a sync is skipped (and logged) when the platform is not configured under Integrations.</p>
                <RequireRole role={["ADMIN", "MANAGER"]}><div className="flex gap-2"><Button variant="outline" onClick={() => setSync("META")}>Sync to Meta</Button><Button variant="outline" onClick={() => setSync("GOOGLE")}>Sync to Google</Button></div></RequireRole>
              </div>
              <DataTable columns={logCols} data={logs.data?.data ?? []} loading={logs.isLoading} error={logs.error ? (logs.error as Error).message : null} getRowId={(x) => x.id}
                pagination={logs.data ? { page, totalPages: logs.data.totalPages, total: logs.data.total, onPageChange: setPage } : undefined} emptyTitle="No syncs yet" emptyText="Sync this campaign’s segment to see its history here." />
            </>
          )}
        </TabsContent>
      </Tabs>

      <ConfirmDialog open={toggle} onOpenChange={setToggle} title={live ? "Pause campaign?" : "Activate campaign?"} confirmLabel={live ? "Pause" : "Activate"}
        description={live ? "Creatives stop being served immediately. You can resume later." : "Creatives from this campaign will start being served to its audience, subject to exclusions and frequency caps."}
        onConfirm={async () => { const r = live ? await pauseCampaign(id) : await activateCampaign(id); if (r.error) { addToast(r.error.message, "error"); return; } addToast(live ? "Campaign paused" : "Campaign activated", "success"); await camp.mutate(); }} />
      <ConfirmDialog open={!!sync} onOpenChange={(o) => !o && setSync(null)} title={`Sync segment to ${sync ? platformLabel(sync) : ""}?`} confirmLabel="Sync"
        description={<>Prepares hashed (SHA-256) emails and phone numbers of customers in “{c.segment?.name}” who gave marketing consent{sync === "WHATSAPP" ? " and WhatsApp consent" : ""}. Raw contact details are never sent.</>}
        onConfirm={async () => { if (!sync || !segmentId) return; const r = await syncSegment(segmentId, sync); if (r.error) { addToast(r.error.message, "error"); return; } addToast(r.data.status === "success" ? `Synced ${r.data.memberCount} members (${r.data.skippedNoConsent} skipped – no consent)` : r.data.status === "skipped" ? `Sync skipped — ${r.data.message ?? "see the log"}` : "Sync failed — see the log", r.data.status === "success" ? "success" : r.data.status === "skipped" ? "info" : "error"); setPage(1); await logs.mutate(); }} />
      <ConfirmDialog open={exclude.open} onOpenChange={(o) => setExclude((e) => ({ ...e, open: o }))} title="Exclude from this campaign" confirmLabel="Exclude"
        description={<div className="space-y-3"><p>Excluded people are never served this campaign. Provide a customer ID or an anonymous visitor ID.</p>
          <Input label="Customer ID" value={exclude.customerId} onChange={(e) => setExclude((x) => ({ ...x, customerId: e.target.value }))} />
          <Input label="Anonymous ID" value={exclude.anonymousId} onChange={(e) => setExclude((x) => ({ ...x, anonymousId: e.target.value }))} />
          <Input label="Reason" value={exclude.reason} maxLength={100} onChange={(e) => setExclude((x) => ({ ...x, reason: e.target.value }))} /></div>}
        onConfirm={async () => {
          if (!exclude.customerId.trim() && !exclude.anonymousId.trim()) { addToast("Enter a customer ID or an anonymous ID", "error"); return; }
          const r = await excludeCustomer(id, { customerId: exclude.customerId.trim() || undefined, anonymousId: exclude.anonymousId.trim() || undefined, reason: exclude.reason.trim() || "manual" });
          if (r.error) { addToast(r.error.message, "error"); return; } addToast("Exclusion added", "success"); await excl.mutate();
        }} />
    </>
  );
}
