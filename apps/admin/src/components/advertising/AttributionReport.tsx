"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { DataTable } from "@/components/ui/DataTable";
import { DateRangePicker, emptyRange, rangeToIso, type DateRange } from "@/components/ui/DateRangePicker";
import { Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { usePaged } from "@/hooks/usePaged";
import { listAttribution, listCampaigns, PLATFORMS, type Attribution } from "@/lib/api/advertising";
import { unwrap } from "@/lib/api/client";
import { formatDateTime, formatINR, fullName, statusLabel } from "@/lib/format";
import { platformLabel } from "./shared";

export function AttributionReport() {
  const [range, setRange] = useState<DateRange>(emptyRange);
  const campaigns = useSWR("ad-attr-campaigns", () => unwrap(listCampaigns({ limit: 100 })), { revalidateOnFocus: false });
  const t = usePaged<Attribution, { platform: string; campaignId: string; dateFrom: string; dateTo: string }>("ad-attribution", (q) => listAttribution({ page: q.page, limit: q.limit, platform: q.platform, campaignId: q.campaignId, dateFrom: q.dateFrom, dateTo: q.dateTo }), { platform: "", campaignId: "", dateFrom: "", dateTo: "" });

  const columns: ColumnDef<Attribution>[] = [
    { header: "Order", id: "order", accessorFn: (a) => a.order.orderNumber, cell: ({ row }) => <Link href={`/orders/${row.original.order.id}`} className="font-semibold text-secondary hover:text-primary">{row.original.order.orderNumber}</Link> },
    { header: "Customer", id: "customer", accessorFn: (a) => fullName(a.customer), cell: ({ row }) => (row.original.customer ? <Link href={`/customers/${row.original.customer.id}`} className="hover:text-primary">{fullName(row.original.customer)}</Link> : <span className="text-zinc-400">Guest</span>) },
    { header: "Platform", id: "platform", accessorFn: (a) => a.platform ?? "", cell: ({ row }) => (row.original.platform ? platformLabel(row.original.platform) : "—") },
    { header: "Model", accessorKey: "attributionModel", cell: ({ row }) => statusLabel(row.original.attributionModel) },
    { header: "Revenue", id: "rev", accessorFn: (a) => Number(a.orderRevenue), cell: ({ row }) => formatINR(row.original.orderRevenue) },
    { header: "Campaign", id: "campaign", accessorFn: (a) => a.campaign?.name ?? "", cell: ({ row }) => (row.original.campaign ? <Link href={`/advertising/campaigns/${row.original.campaign.id}`} className="hover:text-primary">{row.original.campaign.name}</Link> : "—") },
    { header: "Creative", id: "creative", accessorFn: (a) => a.creative?.name ?? "", cell: ({ row }) => row.original.creative?.name ?? "—" },
    { header: "Converted at", accessorKey: "convertedAt", cell: ({ row }) => formatDateTime(row.original.convertedAt) },
  ];
  const toolbar = (
    <div className="flex flex-wrap items-end gap-2">
      <div className="w-40"><Select aria-label="Platform" value={t.filters.platform} onChange={(e) => t.setFilter("platform", e.target.value)}><option value="">All platforms</option>{PLATFORMS.map((p) => <option key={p} value={p}>{platformLabel(p)}</option>)}</Select></div>
      <div className="w-56"><Select aria-label="Campaign" value={t.filters.campaignId} onChange={(e) => t.setFilter("campaignId", e.target.value)}><option value="">All campaigns</option>{(campaigns.data?.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></div>
      <DateRangePicker value={range} onChange={(r) => { setRange(r); const { from, to } = rangeToIso(r); t.setFilter("dateFrom", from ?? ""); t.setFilter("dateTo", to ?? ""); }} />
    </div>
  );
  return (
    <>
      <PageHeader title="Attribution" subtitle="Orders credited to an ad — only when a real click or impression exists inside the attribution window." />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(a) => a.id} toolbar={toolbar} pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        emptyTitle="No attributed conversions" emptyText="Orders appear here after a customer clicks or views a campaign and then buys." />
    </>
  );
}
