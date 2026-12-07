"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Download, FileUp, Plus, Star } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { usePaged } from "@/hooks/usePaged";
import { unwrap } from "@/lib/api/client";
import {
  approveTestimonial, bulkApprove, bulkDelete, bulkReject, deleteTestimonial, downloadCsvTemplate, getTestimonialStats, listTestimonials, pinTestimonial, rejectTestimonial,
  SOURCE_LABEL, TYPE_ICON, unpinTestimonial, type Testimonial,
} from "@/lib/api/testimonials";
import { formatDate } from "@/lib/format";
import { CsvImportModal } from "./CsvImportModal";
import { GoogleImportModal } from "./GoogleImportModal";

const TABS = [["ALL", "All"], ["PENDING", "Pending"], ["APPROVED", "Approved"], ["REJECTED", "Rejected"]] as const;
const Stars = ({ n }: { n: number }) => <span className="inline-flex" aria-label={`${n} out of 5`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`h-4 w-4 ${i <= n ? "fill-amber-400 text-amber-400" : "text-zinc-300"}`} aria-hidden />)}</span>;

type Confirm = { title: string; description: string; label: string; destructive?: boolean; run: () => Promise<{ error: { message: string } | null }>; ok: string };

function expiry(t: Testimonial): string {
  if (!t.featuredOnHomepage) return "—";
  if (!t.homepageExpiresAt) return "Pinned";
  const ms = new Date(t.homepageExpiresAt).getTime() - Date.now();
  if (ms <= 0) return "Expired";
  const h = Math.floor(ms / 3_600_000);
  return h < 48 ? `in ${h}h` : `in ${Math.floor(h / 24)}d`;
}

export function TestimonialsView() {
  const { addToast } = useToast();
  const t = usePaged("testimonials", (q) => listTestimonials({ page: q.page, limit: q.limit, search: q.search, status: q.status === "ALL" ? undefined : q.status }), { status: "ALL" as string });
  const stats = useSWR("testimonial-stats", () => unwrap(getTestimonialStats()), { revalidateOnFocus: false });
  const [selected, setSelected] = useState<Testimonial[]>([]);
  const [tableKey, setTableKey] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [google, setGoogle] = useState(false), [csv, setCsv] = useState(false);

  const refresh = async () => { await Promise.all([t.mutate(), stats.mutate()]); };
  const run = async (key: string, call: () => Promise<{ error: { message: string } | null }>, ok: string) => {
    setBusy(key);
    const r = await call();
    setBusy(null);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast(ok, "success");
    setSelected([]); setTableKey((k) => k + 1);
    await refresh();
  };
  const ids = selected.map((s) => s.id);
  const template = async () => { const e = await downloadCsvTemplate(); if (e) addToast(e, "error"); };

  const cols: ColumnDef<Testimonial>[] = [
    { id: "type", header: "Type", enableSorting: false, cell: ({ row }) => <span title={row.original.type} aria-label={row.original.type}>{TYPE_ICON[row.original.type]}</span> },
    { header: "Reviewer", accessorKey: "customerName", cell: ({ row }) => <div className="max-w-[14rem]"><p className="truncate font-medium">{row.original.customerName}</p>{row.original.customerHandle && <p className="truncate text-xs text-zinc-500">{row.original.customerHandle}</p>}</div> },
    { header: "Rating", accessorKey: "rating", cell: ({ row }) => <Stars n={row.original.rating} /> },
    { header: "Source", accessorKey: "source", cell: ({ row }) => <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-semibold text-zinc-600">{SOURCE_LABEL[row.original.source]}</span> },
    { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { header: "Featured", accessorKey: "featuredOnHomepage", cell: ({ row }) => (row.original.featuredOnHomepage ? <span className="font-semibold text-green-700" aria-label="Featured">✓</span> : <span className="text-zinc-300" aria-label="Not featured">–</span>) },
    { header: "Expires", id: "expires", cell: ({ row }) => <span className="text-xs text-zinc-500">{expiry(row.original)}</span> },
    { header: "Added", accessorKey: "createdAt", cell: ({ row }) => formatDate(row.original.createdAt) },
    {
      id: "actions", header: "Actions", enableSorting: false,
      cell: ({ row }) => {
        const r = row.original;
        return (
          <RequireRole role={WRITE_ROLES}>
            <div className="flex flex-wrap gap-1.5">
              {r.status !== "APPROVED" && <Button size="sm" disabled={!!busy} loading={busy === `a${r.id}`} onClick={() => void run(`a${r.id}`, () => approveTestimonial(r.id), "Testimonial approved")}>Approve</Button>}
              {r.status !== "REJECTED" && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => setConfirm({ title: "Reject this testimonial?", description: "It is removed from the homepage immediately. You can approve it again later.", label: "Reject", destructive: true, run: () => rejectTestimonial(r.id), ok: "Testimonial rejected" })}>Reject</Button>}
              <Button size="sm" variant="outline" disabled={!!busy} loading={busy === `p${r.id}`} onClick={() => void run(`p${r.id}`, () => (r.featuredOnHomepage && !r.homepageExpiresAt ? unpinTestimonial(r.id) : pinTestimonial(r.id)), r.featuredOnHomepage && !r.homepageExpiresAt ? "Unpinned" : "Pinned to homepage")}>{r.featuredOnHomepage && !r.homepageExpiresAt ? "Unpin" : "Pin"}</Button>
              <Button size="sm" variant="outline" asChild><Link href={`/testimonials/${r.id}`}>Edit</Link></Button>
              <Button size="sm" variant="danger" disabled={!!busy} onClick={() => setConfirm({ title: "Delete this testimonial?", description: "This permanently removes it.", label: "Delete", destructive: true, run: () => deleteTestimonial(r.id), ok: "Testimonial deleted" })}>Delete</Button>
            </div>
          </RequireRole>
        );
      },
    },
  ];

  const s = stats.data;
  const STRIP: [string, number | undefined, boolean?][] = [["Total", s?.total], ["Pending", s?.pending, true], ["Featured on homepage", s?.featured], ["Expiring in 24h", s?.expiringIn24h], ["Google sourced", s?.google]];

  return (
    <div className="space-y-4">
      <PageHeader title="Testimonials" subtitle="Written, photo and video testimonials. Approved 4★+ testimonials rotate onto the storefront homepage."
        actions={<RequireRole role={WRITE_ROLES}>
          <Button variant="outline" onClick={() => void template()}><Download className="h-4 w-4" aria-hidden /> Download CSV Template</Button>
          <Button variant="outline" onClick={() => setGoogle(true)}>Google Import</Button>
          <Button variant="outline" onClick={() => setCsv(true)}><FileUp className="h-4 w-4" aria-hidden /> CSV Import</Button>
          <Button asChild><Link href="/testimonials/new"><Plus className="h-4 w-4" aria-hidden /> Add Testimonial</Link></Button>
        </RequireRole>} />
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5" aria-label="Testimonial stats">
        {STRIP.map(([label, v, badge]) => (
          <div key={label} className="card p-3">
            <dt className="text-xs text-zinc-500">{label}</dt>
            <dd className="mt-1 font-display text-xl font-extrabold text-secondary">{stats.isLoading ? <span className="inline-block h-6 w-10 animate-pulse rounded bg-zinc-100" /> : (
              <>{v ?? 0}{badge && (v ?? 0) > 0 && <span className="ml-2 rounded-full bg-warning px-1.5 py-0.5 align-middle text-[11px] font-bold text-white">needs review</span>}</>)}</dd>
          </div>
        ))}
      </dl>
      <Tabs value={t.filters.status} onValueChange={(v) => t.setFilter("status", v)}><TabsList>{TABS.map(([value, label]) => <TabsTrigger key={value} value={value}>{label}</TabsTrigger>)}</TabsList></Tabs>
      <DataTable key={tableKey} columns={cols} data={t.rows} loading={t.loading} error={t.error} getRowId={(r) => r.id} selectable onSelectionChange={setSelected}
        search={{ value: t.search, onChange: t.setSearch, placeholder: "Search name or text" }}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        toolbar={selected.length > 0 ? (
          <RequireRole role={WRITE_ROLES}>
            <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Bulk actions">
              <span className="text-sm font-semibold">{selected.length} selected</span>
              <Button size="sm" onClick={() => setConfirm({ title: `Approve ${selected.length} testimonial(s)?`, description: "4★+ ones are featured on the homepage.", label: "Approve", run: async () => { const r = await bulkApprove({ ids }); return r.error ? r : { error: null }; }, ok: "Approved" })}>Bulk Approve</Button>
              <Button size="sm" variant="outline" onClick={() => setConfirm({ title: `Reject ${selected.length} testimonial(s)?`, description: "They are removed from the homepage.", label: "Reject", destructive: true, run: () => bulkReject(ids), ok: "Rejected" })}>Bulk Reject</Button>
              <Button size="sm" variant="danger" onClick={() => setConfirm({ title: `Delete ${selected.length} testimonial(s)?`, description: "This permanently removes them.", label: "Delete", destructive: true, run: () => bulkDelete(ids), ok: "Deleted" })}>Bulk Delete</Button>
            </div>
          </RequireRole>
        ) : (
          <RequireRole role={WRITE_ROLES}>
            <Button size="sm" variant="outline" onClick={() => setConfirm({ title: "Approve every pending 4★+ testimonial?", description: "All PENDING testimonials rated 4 or 5 stars are approved and featured on the homepage.", label: "Approve all 4★+", run: () => bulkApprove({ minRating: 4 }), ok: "Approved all pending 4★+ testimonials" })}>Approve all pending 4★+</Button>
          </RequireRole>
        )}
        renderExpanded={(r) => (
          <div className="space-y-2 p-3 text-sm">
            {r.title && <p className="font-semibold">{r.title}</p>}
            <p className="whitespace-pre-wrap">{r.body || <span className="text-zinc-400">No written text.</span>}</p>
            {r.videoUrl && <p className="text-xs text-zinc-500">Video: {r.videoUrl}</p>}
            {r.imageUrls.length > 0 && <p className="text-xs text-zinc-500">{r.imageUrls.length} image(s)</p>}
            {r.product && <p className="text-xs text-zinc-500">Product: {r.product.name}</p>}
            {r.adminNote && <p className="rounded bg-zinc-50 p-2 text-xs"><b>Note:</b> {r.adminNote}</p>}
          </div>
        )}
        emptyTitle="No testimonials yet" emptyText="Add one manually, import Google reviews, or upload a CSV." />
      <ConfirmDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)} title={confirm?.title ?? ""} description={confirm?.description ?? ""} confirmLabel={confirm?.label} destructive={confirm?.destructive}
        onConfirm={async () => { if (confirm) await run("confirm", confirm.run, confirm.ok); }} />
      <GoogleImportModal open={google} onOpenChange={setGoogle} onDone={() => void refresh()} />
      <CsvImportModal open={csv} onOpenChange={setCsv} onDone={() => void refresh()} />
    </div>
  );
}
