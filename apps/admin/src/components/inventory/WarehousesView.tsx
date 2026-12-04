"use client";

import { Pencil, Plus, Warehouse } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { createWarehouse, listWarehouses, updateWarehouse } from "@/lib/api/inventory";
import type { Warehouse as WH } from "@/types/api";

const FIELDS = ["line1", "city", "state", "pincode", "country"] as const;

function WarehouseModal({ wh, onClose, onSaved }: { wh: WH | null; onClose: () => void; onSaved: () => void }) {
  const { addToast } = useToast();
  const a = (wh?.address ?? {}) as Record<string, string>;
  const [name, setName] = useState(wh?.name ?? "");
  const [addr, setAddr] = useState<Record<string, string>>(Object.fromEntries(FIELDS.map((f) => [f, a[f] ?? ""])));
  const [active, setActive] = useState(wh?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    // Keep any extra address keys the warehouse already had (e.g. seeded data) while editing the known ones.
    const address = { ...a, ...Object.fromEntries(Object.entries(addr).filter(([, v]) => v.trim() !== "")) };
    const r = wh ? await updateWarehouse(wh.id, { name: name.trim(), address, isActive: active }) : await createWarehouse({ name: name.trim(), address, isActive: active });
    setBusy(false);
    if (r.error) addToast(r.error.message, "error"); else { addToast("Warehouse saved", "success"); onSaved(); }
  };
  return (
    <Modal open onOpenChange={(o) => !o && !busy && onClose()} title={wh ? "Edit warehouse" : "Add warehouse"}>
      <div className="space-y-3">
        <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <Input label="Address line" value={addr.line1} onChange={(e) => setAddr({ ...addr, line1: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="City" value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} />
          <Input label="State" value={addr.state} onChange={(e) => setAddr({ ...addr, state: e.target.value })} />
          <Input label="Pincode" value={addr.pincode} onChange={(e) => setAddr({ ...addr, pincode: e.target.value })} />
          <Input label="Country" value={addr.country} onChange={(e) => setAddr({ ...addr, country: e.target.value })} />
        </div>
        <Switch label="Active" checked={active} onCheckedChange={setActive} />
        <div className="flex justify-end gap-3 pt-2"><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={save} loading={busy} disabled={!name.trim()}>Save</Button></div>
      </div>
    </Modal>
  );
}

export function WarehousesView() {
  const { data, error, isLoading, mutate } = useSWR("warehouses", () => unwrap(listWarehouses()), { revalidateOnFocus: false });
  const [editing, setEditing] = useState<WH | "new" | null>(null);
  return (
    <>
      <PageHeader title="Warehouses" subtitle={undefined} actions={<><Button asChild variant="outline"><Link href="/inventory">← Inventory</Link></Button><RequireRole role={WRITE_ROLES}><Button onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add Warehouse</Button></RequireRole></>} />
      {isLoading ? <Skeleton className="h-32" /> : error ? <p role="alert" className="text-error">{(error as Error).message}</p> : !data?.length ? <div className="card"><EmptyState icon={Warehouse} heading="No warehouses yet" /></div> : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.map((w) => {
          const ad = w.address as Record<string, string>;
          return (
            <li key={w.id} className="card p-4">
              <div className="flex items-start justify-between gap-2"><p className="font-semibold text-secondary">{w.name}</p><StatusBadge status={w.isActive ? "ACTIVE" : "INACTIVE"} /></div>
              <p className="mt-1 text-sm text-zinc-500">{[ad.line1, ad.city, ad.state, ad.pincode, ad.country].filter(Boolean).join(", ") || "No address"}</p>
              <RequireRole role={WRITE_ROLES}><Button variant="outline" size="sm" className="mt-3" onClick={() => setEditing(w)}><Pencil className="h-4 w-4" /> Edit</Button></RequireRole>
            </li>
          );
        })}</ul>
      )}
      {editing && <WarehouseModal wh={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void mutate(); }} />}
    </>
  );
}
