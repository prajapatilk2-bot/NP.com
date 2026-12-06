"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { formatINR } from "@/lib/format";
import { adjustPackagingStock, createPackaging, deletePackaging, listPackaging, updatePackaging, type Packaging } from "@/lib/api/shipping";
import { useRun } from "./common";

const EMPTY = { name: "", lengthCm: "", widthCm: "", heightCm: "", weightGrams: "", maxWeightGrams: "", stock: "0", reorderLevel: "10", costPrice: "0" };

function StockEditor({ p, onSave, busy }: { p: Packaging; onSave: (delta: number) => void; busy: boolean }) {
  const [v, setV] = useState(String(p.stock));
  const delta = Number(v) - p.stock;
  return (
    <div className="flex items-center gap-2">
      <input aria-label={`Stock for ${p.name}`} type="number" min={0} className="h-8 w-20 rounded-md border border-zinc-300 px-2 text-sm" value={v} onChange={(e) => setV(e.target.value)} />
      <Button size="sm" variant="outline" disabled={busy || !Number.isInteger(delta) || delta === 0 || Number(v) < 0} loading={busy} onClick={() => onSave(delta)}>Save</Button>
    </div>
  );
}

export function PackagingView() {
  const { data, isLoading, error, mutate } = useSWR("shipping-packaging", () => unwrap(listPackaging()));
  const { run, busy } = useRun(() => mutate());
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [del, setDel] = useState<Packaging | null>(null);
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = "Required";
    for (const k of ["lengthCm", "widthCm", "heightCm", "maxWeightGrams"] as const) if (!(Number(f[k]) > 0)) e[k] = "Must be > 0";
    if (!(Number(f.weightGrams) >= 0) || f.weightGrams === "") e.weightGrams = "Required";
    setErrs(e);
    if (Object.keys(e).length) return;
    const r = await run("add", () => createPackaging({ name: f.name.trim(), lengthCm: Number(f.lengthCm), widthCm: Number(f.widthCm), heightCm: Number(f.heightCm), weightGrams: Number(f.weightGrams), maxWeightGrams: Number(f.maxWeightGrams), stock: Number(f.stock) || 0, reorderLevel: Number(f.reorderLevel) || 0, costPrice: Number(f.costPrice) || 0 }), "Packaging added");
    if (r) { setOpen(false); setF(EMPTY); }
  };

  const columns: ColumnDef<Packaging, any>[] = [ // eslint-disable-line @typescript-eslint/no-explicit-any
    { header: "Name", accessorKey: "name", cell: ({ row }) => <div className="flex items-center gap-2"><span className="font-semibold">{row.original.name}</span>{row.original.stock <= row.original.reorderLevel && <StatusBadge status="PENDING" label="Low Stock" />}</div> },
    { header: "L×W×H cm", id: "dim", cell: ({ row }) => `${row.original.lengthCm}×${row.original.widthCm}×${row.original.heightCm}` },
    { header: "Weight", accessorKey: "weightGrams", cell: ({ getValue }) => `${getValue()} g` },
    { header: "Max weight", accessorKey: "maxWeightGrams", cell: ({ getValue }) => `${getValue()} g` },
    { header: "Stock", accessorKey: "stock", cell: ({ row }) => (
      <RequireRole role={WRITE_ROLES} fallback={<span>{row.original.stock}</span>}><StockEditor key={`${row.original.id}-${row.original.stock}`} p={row.original} busy={busy === row.original.id} onSave={(d) => run(row.original.id, () => adjustPackagingStock(row.original.id, d), "Stock updated")} /></RequireRole>) },
    { header: "Reorder at", accessorKey: "reorderLevel", cell: ({ row }) => (
      <RequireRole role={WRITE_ROLES} fallback={<span>{row.original.reorderLevel}</span>}>
        <input aria-label={`Reorder level for ${row.original.name}`} type="number" min={0} defaultValue={row.original.reorderLevel} className="h-8 w-16 rounded-md border border-zinc-300 px-2 text-sm"
          onBlur={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= 0 && n !== row.original.reorderLevel) run(`rl${row.original.id}`, () => updatePackaging(row.original.id, { reorderLevel: n }), "Reorder level updated"); }} />
      </RequireRole>) },
    { header: "Cost", accessorKey: "costPrice", cell: ({ getValue }) => formatINR(getValue()) },
    { header: "Active", id: "act", cell: ({ row }) => <StatusBadge status={row.original.isActive ? "ACTIVE" : "INACTIVE"} /> },
    { header: "", id: "x", enableSorting: false, cell: ({ row }) => <RequireRole role={WRITE_ROLES}><Button variant="ghost" size="icon" aria-label={`Delete ${row.original.name}`} onClick={() => setDel(row.original)}><Trash2 className="h-4 w-4 text-error" aria-hidden /></Button></RequireRole> },
  ];

  const field = (k: keyof typeof EMPTY, label: string, type = "number", hint?: string) => <Input label={label} type={type} step="any" min={0} value={f[k]} onChange={set(k)} error={errs[k]} hint={hint} />;
  return (
    <div className="space-y-4">
      <PageHeader title="Packaging materials" subtitle="Boxes the bin-packing picks from. Stock drops by 1 when an order's shipment is created." actions={<RequireRole role={WRITE_ROLES}><Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" aria-hidden />Add Packaging</Button></RequireRole>} />
      <DataTable columns={columns} data={data ?? []} loading={isLoading} error={error ? (error as Error).message : null} getRowId={(r) => r.id} emptyTitle="No packaging yet" emptyText="Add the box sizes you ship in so orders can be packed automatically." />
      <Modal open={open} onOpenChange={setOpen} title="Add packaging" description="Internal dimensions in cm; weights in grams.">
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><Input label="Name" value={f.name} onChange={set("name")} error={errs.name} placeholder="Small Box" /></div>
          {field("lengthCm", "Length (cm)")}{field("widthCm", "Width (cm)")}{field("heightCm", "Height (cm)")}{field("weightGrams", "Box weight (g)")}
          {field("maxWeightGrams", "Max load (g)")}{field("costPrice", "Cost price (₹)")}{field("stock", "Stock")}{field("reorderLevel", "Reorder level")}
          <div className="col-span-2 flex justify-end gap-2"><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy === "add"} disabled={busy === "add"} onClick={submit}>Add packaging</Button></div>
        </div>
      </Modal>
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Delete packaging?" destructive confirmLabel="Delete" description={`Remove "${del?.name}"? If past shipments used it, it is deactivated instead.`} onConfirm={async () => { if (del) await run("del", () => deletePackaging(del.id), "Packaging removed"); setDel(null); }} />
    </div>
  );
}
