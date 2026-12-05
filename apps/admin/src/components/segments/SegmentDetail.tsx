"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/context/ToastContext";
import { usePaged } from "@/hooks/usePaged";
import { listCategories } from "@/lib/api/categories";
import { unwrap } from "@/lib/api/client";
import { listProducts } from "@/lib/api/products";
import { AutoManagedBadge } from "@/components/segments/AutoManagedBadge";
import { describeCondition, evaluateSegment, getSegment, getSegmentMembers, isGroup, type Group, type SegmentMember } from "@/lib/api/segments";
import { formatDateTime, fullName } from "@/lib/format";
import type { Category } from "@/types/api";

const flat = (cs: Category[]): { id: string; name: string }[] => cs.flatMap((c) => [{ id: c.id, name: c.name }, ...flat(c.children ?? [])]);

const memberCols: ColumnDef<SegmentMember>[] = [
  { header: "Customer", id: "name", accessorFn: (m) => fullName(m.customer), cell: ({ row }) => <span className="font-medium text-secondary">{fullName(row.original.customer) || "—"}</span> },
  { header: "Email", id: "email", accessorFn: (m) => m.customer.email },
  { header: "Joined segment", accessorKey: "joinedAt", cell: ({ row }) => formatDateTime(row.original.joinedAt) },
  { header: "", id: "360", enableSorting: false, cell: ({ row }) => <Link href={`/customers/${row.original.customer.id}/360`} className="text-primary hover:underline">Customer 360</Link> },
];

export function SegmentDetail({ id }: { id: string }) {
  const { addToast } = useToast();
  const [starting, setStarting] = useState(false);
  // Poll only while a background evaluation is running.
  const seg = useSWR(["segment", id], () => unwrap(getSegment(id)), { revalidateOnFocus: false, refreshInterval: (d) => (d?.lastEvaluation?.status === "running" ? 2000 : 0) });
  const products = useSWR("seg-products", () => unwrap(listProducts({ limit: 100 })), { revalidateOnFocus: false });
  const categories = useSWR("seg-categories", () => unwrap(listCategories()), { revalidateOnFocus: false });
  const members = usePaged<SegmentMember, Record<string, never>>(`seg-members-${id}`, (q) => getSegmentMembers(id, { page: q.page, limit: q.limit }), {}, 20);

  const names = useMemo(() => {
    const p = new Map((products.data?.data ?? []).map((x) => [x.id, x.name]));
    const c = new Map(flat(categories.data ?? []).map((x) => [x.id, x.name]));
    return { product: (i: string) => p.get(i) ?? i, category: (i: string) => c.get(i) ?? i };
  }, [products.data, categories.data]);

  const run = async () => {
    setStarting(true);
    const r = await evaluateSegment(id);
    setStarting(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast(`Evaluating ${r.data.total} customers in the background…`, "info");
    await seg.mutate();
  };

  if (seg.isLoading) return <Skeleton className="h-96" />;
  if (seg.error || !seg.data) return <p role="alert" className="text-error">{(seg.error as Error | undefined)?.message ?? "Segment not found"}</p>;
  const s = seg.data;
  const ev = s.lastEvaluation;
  const running = ev?.status === "running";

  const renderGroup = (g: Group, depth = 0): React.ReactNode => (
    <ul className={depth ? "ml-5 mt-1 list-disc space-y-1" : "list-disc space-y-1 pl-5"}>
      {g.conditions.map((n, i) => (
        <li key={i} className="text-sm text-zinc-700">
          {isGroup(n) ? <>{n.operator === "AND" ? "All of" : "Any of"}:{renderGroup(n, depth + 1)}</> : describeCondition(n, names)}
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <PageHeader title={s.name} subtitle={s.description ?? undefined}
        actions={<>{s.isAutoManaged && <AutoManagedBadge />}<StatusBadge status={s.isActive ? "ACTIVE" : "INACTIVE"} />{!s.isAutoManaged && <RequireRole role={["ADMIN", "MANAGER"]}>
          <Button variant="outline" size="sm" asChild><Link href={`/segments/${id}/edit`}>Edit</Link></Button>
          <Button size="sm" onClick={run} loading={starting || running} disabled={running}><RefreshCw className="h-4 w-4" aria-hidden /> {running ? "Evaluating…" : "Re-evaluate now"}</Button>
        </RequireRole>}</>} />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-2 font-display font-bold text-secondary">Who is in this segment</h2>
          <p className="mb-2 text-sm font-semibold text-secondary">Customers where {s.rules.operator === "AND" ? "ALL" : "ANY"} of these are true:</p>
          {renderGroup(s.rules)}
        </section>
        <section className="card p-4" aria-live="polite">
          <h2 className="mb-2 font-display font-bold text-secondary">Last evaluation</h2>
          {!ev ? <p className="text-sm text-zinc-500">Never evaluated. Use “Re-evaluate now” to fill this segment.</p> : running ? <p className="text-sm text-zinc-600">Running… started {formatDateTime(ev.startedAt)}. This page updates automatically.</p> : ev.status === "failed" ? <p role="alert" className="text-sm text-error">Failed: {ev.error ?? "unknown error"}</p> : (
            <dl className="grid grid-cols-3 gap-3 text-center">
              {[["Added", ev.added ?? 0], ["Removed", ev.removed ?? 0], ["Total members", ev.total ?? s.memberCount]].map(([l, v]) => <div key={l as string} className="rounded-lg bg-zinc-50 p-3"><dt className="text-xs text-zinc-500">{l}</dt><dd className="font-display text-xl font-extrabold text-secondary">{v}</dd></div>)}
            </dl>
          )}
          {ev?.status === "completed" && (ev.failed ?? 0) > 0 && <p className="mt-2 text-xs text-amber-700">{ev.failed} customer(s) could not be evaluated.</p>}
          {s.lastSyncAt && <p className="mt-2 text-xs text-zinc-500">Last sync {formatDateTime(s.lastSyncAt)}</p>}
        </section>
      </div>

      <h2 className="mb-2 mt-6 font-display font-bold text-secondary">Members ({s.memberCount})</h2>
      <DataTable columns={memberCols} data={members.rows} loading={members.loading} error={members.error} getRowId={(m) => m.customer.id} pagination={{ page: members.page, totalPages: members.totalPages, total: members.total, onPageChange: members.setPage }} emptyTitle="No members yet" emptyText="Run an evaluation to find matching customers." />
    </>
  );
}
