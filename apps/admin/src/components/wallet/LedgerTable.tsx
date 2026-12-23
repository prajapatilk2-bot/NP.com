"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Download } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/FormField";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { inr } from "@/lib/api/payments-delivery";
import { downloadLedgerCsv, getCustomerLedger, getLedger, type LedgerRow, TX_LABEL, TX_TYPES } from "@/lib/api/wallet";
import { formatDateTime } from "@/lib/format";

/** Wallet ledger with filters + paging. With `customerId` it shows one customer's ledger; otherwise everyone's (with CSV export). */
export function LedgerTable({ customerId, refreshKey = 0 }: { customerId?: string; refreshKey?: number }) {
  const [f, setF] = useState({ type: "", bucket: "", direction: "", from: "", to: "", customerId: "" });
  const [page, setPage] = useState(1);
  const { addToast } = useToast();
  const filter = { type: f.type || undefined, bucket: f.bucket || undefined, direction: f.direction || undefined, from: f.from ? new Date(f.from).toISOString() : undefined, to: f.to ? new Date(`${f.to}T23:59:59`).toISOString() : undefined };
  const key = ["wallet-ledger", customerId ?? f.customerId, JSON.stringify(filter), page, refreshKey];
  const { data, isLoading, error } = useSWR(key, () => unwrap(customerId ? getCustomerLedger(customerId, { ...filter, page, limit: 20 }) : getLedger({ ...filter, customerId: f.customerId.trim() || undefined, page, limit: 20 })), { revalidateOnFocus: false });
  const set = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setPage(1); };

  const columns: ColumnDef<LedgerRow>[] = [
    { header: "Date", id: "date", cell: ({ row }) => <span className="whitespace-nowrap">{formatDateTime(row.original.createdAt)}</span> },
    ...(customerId ? [] : [{ header: "Customer", id: "customer", cell: ({ row }: { row: { original: LedgerRow } }) => row.original.wallet ? <Link href={`/customers/${row.original.wallet.customerId}`} className="text-primary hover:underline">{row.original.wallet.customer.email}</Link> : "—" } as ColumnDef<LedgerRow>]),
    { header: "Type", id: "type", cell: ({ row }) => <span>{TX_LABEL[row.original.type]}<span className={`ml-2 rounded px-1.5 text-xs ${row.original.bucket === "CASH" ? "bg-blue-100 text-blue-700" : "bg-amber-100 text-amber-700"}`}>{row.original.bucket === "CASH" ? "Cash" : "Promo"}</span></span> },
    { header: "Amount", id: "amount", cell: ({ row }) => <span className={row.original.amountPaise > 0 ? "font-semibold text-green-700" : "font-semibold text-red-700"}>{row.original.amountPaise > 0 ? "+" : "−"}{inr(Math.abs(row.original.amountPaise))}</span> },
    { header: "Balance after", id: "after", cell: ({ row }) => inr(row.original.balanceAfterPaise) },
    { header: "Expires", id: "expires", cell: ({ row }) => row.original.expiresAt ? <span className="whitespace-nowrap">{formatDateTime(row.original.expiresAt)}{row.original.remainingForExpiryPaise ? <span className="text-xs text-zinc-500"> · {inr(row.original.remainingForExpiryPaise)} left</span> : ""}</span> : "—" },
    { header: "Note", id: "note", cell: ({ row }) => <span className="text-zinc-600">{row.original.note ?? "—"}</span> },
  ];

  return (
    <div className="space-y-3">
      <div className="card grid gap-3 p-3 sm:grid-cols-3 lg:grid-cols-6">
        <Select label="Type" value={f.type} onChange={(e) => set({ type: e.target.value })}><option value="">All types</option>{TX_TYPES.map((t) => <option key={t} value={t}>{TX_LABEL[t]}</option>)}</Select>
        <Select label="Balance" value={f.bucket} onChange={(e) => set({ bucket: e.target.value })}><option value="">Cash + promo</option><option value="CASH">Cash</option><option value="PROMO">Promo</option></Select>
        <Select label="Direction" value={f.direction} onChange={(e) => set({ direction: e.target.value })}><option value="">Credits + debits</option><option value="CREDIT">Credits</option><option value="DEBIT">Debits</option></Select>
        <Input label="From" type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} />
        <Input label="To" type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
        {customerId ? <div /> : <Input label="Customer ID" value={f.customerId} onChange={(e) => set({ customerId: e.target.value })} placeholder="optional" />}
      </div>
      {!customerId && <div className="flex justify-end"><Button variant="outline" onClick={async () => { const e = await downloadLedgerCsv({ ...filter, customerId: f.customerId.trim() || undefined }); if (e) addToast(e, "error"); }}><Download className="h-4 w-4" aria-hidden /> Export CSV</Button></div>}
      <DataTable columns={columns} data={data?.data ?? []} loading={isLoading} error={error ? (error as Error).message : undefined} getRowId={(r) => r.id} emptyTitle="No wallet activity"
        pagination={data ? { page: data.meta.page, totalPages: data.meta.totalPages, total: data.meta.total, onPageChange: setPage } : undefined} />
    </div>
  );
}
