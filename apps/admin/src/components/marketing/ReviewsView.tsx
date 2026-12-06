"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Check, Star, X } from "lucide-react";
import { useState } from "react";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { Textarea } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { usePaged } from "@/hooks/usePaged";
import { approveReview, deleteReview, listReviews, rejectReview, replyReview, type AdminReview } from "@/lib/api/marketing";
import { formatDate } from "@/lib/format";

export const Stars = ({ n }: { n: number }) => (
  <span className="inline-flex" aria-label={`${n} out of 5`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`h-4 w-4 ${i <= n ? "fill-amber-400 text-amber-400" : "text-zinc-300"}`} aria-hidden />)}</span>
);

const TABS = [["ALL", "All"], ["PENDING", "Pending"], ["APPROVED", "Approved"], ["REJECTED", "Rejected"]] as const;

export function ReviewsView() {
  const { addToast } = useToast();
  const t = usePaged("reviews", (q) => listReviews({ page: q.page, limit: q.limit, status: q.status === "ALL" ? undefined : q.status }), { status: "ALL" as string });
  const [busy, setBusy] = useState<string | null>(null);
  const [reply, setReply] = useState<AdminReview | null>(null), [replyText, setReplyText] = useState("");
  const [del, setDel] = useState<AdminReview | null>(null);

  const run = async (key: string, call: () => Promise<{ error: { message: string } | null }>, ok: string) => {
    setBusy(key);
    const r = await call();
    setBusy(null);
    if (r.error) { addToast(r.error.message, "error"); return false; }
    addToast(ok, "success");
    await t.mutate();
    return true;
  };

  const cols: ColumnDef<AdminReview>[] = [
    { header: "Product", accessorFn: (r) => r.product.name, cell: ({ row }) => <div className="max-w-[14rem]"><p className="truncate font-medium">{row.original.product.name}</p>{row.original.title && <p className="truncate text-xs text-zinc-500">“{row.original.title}”</p>}</div> },
    { header: "Customer", accessorFn: (r) => (r.customer ? `${r.customer.firstName} ${r.customer.lastName}` : "—") },
    { header: "Rating", accessorKey: "rating", cell: ({ row }) => <Stars n={row.original.rating} /> },
    { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { header: "Verified", accessorKey: "isVerified", cell: ({ row }) => (row.original.isVerified ? <span className="text-xs font-semibold text-green-700">Verified</span> : <span className="text-xs text-zinc-400">—</span>) },
    { header: "Date", accessorKey: "createdAt", cell: ({ row }) => formatDate(row.original.createdAt) },
    {
      id: "actions", header: "Actions", enableSorting: false,
      cell: ({ row }) => (
        <RequireRole role={WRITE_ROLES}>
          <div className="flex flex-wrap gap-1.5">
            {row.original.status !== "APPROVED" && <Button size="sm" disabled={!!busy} loading={busy === `a${row.original.id}`} onClick={() => void run(`a${row.original.id}`, () => approveReview(row.original.id), "Review approved")}><Check className="h-3.5 w-3.5" aria-hidden /> Approve</Button>}
            {row.original.status !== "REJECTED" && <Button size="sm" variant="outline" disabled={!!busy} loading={busy === `r${row.original.id}`} onClick={() => void run(`r${row.original.id}`, () => rejectReview(row.original.id), "Review rejected")}><X className="h-3.5 w-3.5" aria-hidden /> Reject</Button>}
            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => { setReply(row.original); setReplyText(row.original.adminReply ?? ""); }}>Reply</Button>
            <Button size="sm" variant="danger" disabled={!!busy} onClick={() => setDel(row.original)}>Delete</Button>
          </div>
        </RequireRole>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Reviews" subtitle="Moderate customer product reviews. Approved reviews feed the product rating and structured data." />
      <Tabs value={t.filters.status} onValueChange={(v) => t.setFilter("status", v)}><TabsList>{TABS.map(([value, label]) => <TabsTrigger key={value} value={value}>{label}</TabsTrigger>)}</TabsList></Tabs>
      <DataTable columns={cols} data={t.rows} loading={t.loading} error={t.error} getRowId={(r) => r.id}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        renderExpanded={(r) => (
          <div className="space-y-2 p-3 text-sm">
            <p className="whitespace-pre-wrap">{r.body || <span className="text-zinc-400">No written review.</span>}</p>
            {r.adminReply && <p className="rounded bg-zinc-50 p-2"><b>Your reply:</b> {r.adminReply}</p>}
            <p className="text-xs text-zinc-500">Helpful votes: {r.helpfulCount}{r.customer ? ` · ${r.customer.email}` : ""}</p>
          </div>
        )}
        emptyTitle="No reviews" emptyText="Customer reviews will show up here for moderation." />
      <Modal open={!!reply} onOpenChange={(o) => !o && setReply(null)} title="Reply to review" description="Shown publicly as “Response from NutroPact”.">
        <Textarea label="Reply" value={replyText} maxLength={1000} onChange={(e) => setReplyText(e.target.value)} />
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setReply(null)}>Cancel</Button>
          <Button loading={busy === "reply"} onClick={async () => { if (reply && (await run("reply", () => replyReview(reply.id, replyText), "Reply saved"))) setReply(null); }}>Save reply</Button>
        </div>
      </Modal>
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Delete this review?" destructive confirmLabel="Delete" description="The review is removed permanently and the product rating is recalculated." onConfirm={async () => { if (del) await run("del", () => deleteReview(del.id), "Review deleted"); setDel(null); }} />
    </div>
  );
}
