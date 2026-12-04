"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { SlidersHorizontal, Warehouse as WarehouseIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { ExportButton } from "@/components/ui/ExportButton";
import { Input, Select } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { usePaged } from "@/hooks/usePaged";
import { unwrap } from "@/lib/api/client";
import { adjustStock, listInventory, listWarehouses } from "@/lib/api/inventory";
import type { InventoryRow } from "@/types/api";

function AdjustModal({ row, onClose, onDone }: { row: InventoryRow; onClose: () => void; onDone: () => void }) {
  const { addToast } = useToast();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const n = Number(amount);
  const valid = Number.isInteger(n) && n !== 0 && reason.trim().length > 0 && row.quantity + n >= 0;
  const submit = async () => {
    setBusy(true);
    const r = await adjustStock(row.variant.id, { warehouseId: row.warehouse.id, adjustment: n, reason: reason.trim() });
    setBusy(false);
    if (r.error) addToast(r.error.message, "error"); else { addToast("Stock adjusted", "success"); onDone(); }
  };
  return (
    <Modal open onOpenChange={(o) => !o && !busy && onClose()} title="Adjust stock" description={`${row.variant.product.name} — ${row.variant.name} (${row.warehouse.name})`}>
      <div className="space-y-3">
        <p className="text-sm">Current quantity: <b>{row.quantity}</b> · reserved {row.reservedQuantity}</p>
        <Input label="Adjustment (+ add / − remove)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} error={amount && !valid && n !== 0 && row.quantity + n < 0 ? "Can't go below zero" : undefined} hint={valid ? `New quantity: ${row.quantity + n}` : undefined} />
        <Input label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        <div className="flex justify-end gap-3 pt-2"><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={submit} loading={busy} disabled={!valid}>Apply adjustment</Button></div>
      </div>
    </Modal>
  );
}

export function InventoryView() {
  const [adjusting, setAdjusting] = useState<InventoryRow | null>(null);
  const wh = useSWR("warehouses", () => unwrap(listWarehouses()), { revalidateOnFocus: false });
  const t = usePaged<InventoryRow, { lowStock: boolean; warehouseId: string }>("inventory", (q) => listInventory({ page: q.page, limit: q.limit, search: q.search, lowStock: q.lowStock || undefined, warehouseId: q.warehouseId || undefined }), { lowStock: false, warehouseId: "" });

  // lowStock mode returns variant-level rows (no per-warehouse row), so adjusting is only offered in normal mode.
  const columns: ColumnDef<InventoryRow>[] = [
    { header: "Product", id: "product", accessorFn: (r) => r.variant?.product?.name ?? "", cell: ({ row }) => <span className="font-semibold text-secondary">{row.original.variant?.product?.name}</span> },
    { header: "Variant", id: "variant", accessorFn: (r) => r.variant?.name ?? "" },
    { header: "SKU", id: "sku", accessorFn: (r) => r.variant?.sku ?? "", cell: ({ row }) => <span className="font-mono text-xs">{row.original.variant?.sku}</span> },
    { header: "Warehouse", id: "warehouse", accessorFn: (r) => r.warehouse?.name ?? "—" },
    { header: "In stock", accessorKey: "quantity" },
    { header: "Reserved", accessorKey: "reservedQuantity" },
    { header: "Available", accessorKey: "available", cell: ({ row }) => <b>{row.original.available}</b> },
    { header: "Alert", id: "alert", enableSorting: false, cell: ({ row }) => row.original.available < (row.original.variant?.lowStockThreshold ?? 0) ? <span className="rounded-full bg-error/10 px-2 py-0.5 text-xs font-semibold text-red-700">Low stock</span> : null },
    { header: "", id: "actions", enableSorting: false, cell: ({ row }) => <RequireRole role={WRITE_ROLES}><Button variant="outline" size="sm" onClick={() => setAdjusting(row.original)}><SlidersHorizontal className="h-4 w-4" /> Adjust</Button></RequireRole> },
  ];

  return (
    <>
      <PageHeader title="Inventory" subtitle="Stock per variant and warehouse" actions={<>
        <ExportButton rows={t.rows} filename="inventory" columns={[{ header: "Product", value: (r) => r.variant?.product?.name }, { header: "Variant", value: (r) => r.variant?.name }, { header: "SKU", value: (r) => r.variant?.sku }, { header: "Warehouse", value: (r) => r.warehouse?.name }, { header: "In stock", value: (r) => r.quantity }, { header: "Reserved", value: (r) => r.reservedQuantity }, { header: "Available", value: (r) => r.available }]} />
        <Button asChild variant="outline"><Link href="/inventory/warehouses"><WarehouseIcon className="h-4 w-4" /> Warehouses</Link></Button>
      </>} />
      {t.filters.lowStock && <p className="mb-2 text-sm text-zinc-500">Low-stock view lists variants below their threshold (totals across warehouses).</p>}
      <DataTable columns={t.filters.lowStock ? lowColumns : columns} data={t.filters.lowStock ? (t.rows as unknown as LowRow[]) as never : t.rows} loading={t.loading} error={t.error}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        search={{ value: t.search, onChange: t.setSearch, placeholder: "Search product, variant or SKU…" }}
        emptyTitle={t.filters.lowStock ? "No low-stock variants" : "No inventory records"}
        toolbar={<>
          <Switch label="Low stock only" checked={t.filters.lowStock} onCheckedChange={(v) => t.setFilter("lowStock", v)} />
          <Select aria-label="Warehouse" value={t.filters.warehouseId} onChange={(e) => t.setFilter("warehouseId", e.target.value)} className="w-48"><option value="">All warehouses</option>{(wh.data ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
        </>} />
      {adjusting && <AdjustModal row={adjusting} onClose={() => setAdjusting(null)} onDone={() => { setAdjusting(null); void t.mutate(); }} />}
    </>
  );
}

type LowRow = { variantId: string; sku: string; variantName: string; productName: string; lowStockThreshold: number; available: number };
const lowColumns = [
  { header: "Product", accessorKey: "productName" }, { header: "Variant", accessorKey: "variantName" },
  { header: "SKU", accessorKey: "sku" }, { header: "Available", accessorKey: "available" }, { header: "Threshold", accessorKey: "lowStockThreshold" },
] as unknown as ColumnDef<InventoryRow>[];
