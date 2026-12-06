"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Settings2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Switch } from "@/components/ui/Switch";
import { ADMIN_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { createProvider, deleteProvider, listProviders, setProviderEnabled, type Provider, type ProviderType } from "@/lib/api/shipping";
import { useRun } from "./common";

export function ProvidersView() {
  const { data, isLoading, error, mutate } = useSWR("shipping-providers", () => unwrap(listProviders()));
  const { run, busy } = useRun(() => mutate());
  const [adding, setAdding] = useState(false);
  const [del, setDel] = useState<Provider | null>(null);
  const [form, setForm] = useState<{ name: string; type: ProviderType; priority: string }>({ name: "", type: "SHIPROCKET", priority: "0" });
  const [formErr, setFormErr] = useState<string | null>(null);

  const add = async () => {
    if (!form.name.trim()) { setFormErr("Name is required"); return; }
    const r = await run("add", () => createProvider({ name: form.name.trim(), type: form.type, priority: Number(form.priority) || 0 }), "Provider added — configure its credentials next");
    if (r) { setAdding(false); setForm({ name: "", type: "SHIPROCKET", priority: "0" }); setFormErr(null); }
  };

  const columns: ColumnDef<Provider, any>[] = [ // eslint-disable-line @typescript-eslint/no-explicit-any
    { header: "Provider", accessorKey: "name", cell: ({ row }) => <div><p className="font-semibold">{row.original.name}</p><p className="text-xs text-zinc-500">{row.original.type}</p></div> },
    { header: "Priority", accessorKey: "priority", cell: ({ getValue }) => <span title="Lower number = tried first">{getValue()}</span> },
    { header: "Credentials", id: "cfg", cell: ({ row }) => <StatusBadge status={row.original.configured ? "ACTIVE" : "PENDING"} label={row.original.configured ? "Configured" : "Not configured"} /> },
    { header: "Enabled", id: "en", enableSorting: false, cell: ({ row }) => (
      <RequireRole role={ADMIN_ROLES} fallback={<StatusBadge status={row.original.isEnabled ? "ACTIVE" : "INACTIVE"} />}>
        <Switch checked={row.original.isEnabled} disabled={busy === row.original.id} label={`Enable ${row.original.name}`} onCheckedChange={(v) => run(row.original.id, () => setProviderEnabled(row.original.id, v), v ? "Provider enabled" : "Provider disabled")} />
      </RequireRole>) },
    { header: "", id: "act", enableSorting: false, cell: ({ row }) => (
      <div className="flex justify-end gap-2">
        <RequireRole role={ADMIN_ROLES}>
          <Button asChild variant="outline" size="sm"><Link href={`/shipping/providers/${row.original.id}/configure`}><Settings2 className="h-4 w-4" aria-hidden />Configure</Link></Button>
          <Button variant="ghost" size="icon" aria-label={`Delete ${row.original.name}`} onClick={() => setDel(row.original)}><Trash2 className="h-4 w-4 text-error" aria-hidden /></Button>
        </RequireRole>
      </div>) },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Shipping providers" subtitle="Couriers the automation can book with. Credentials are stored in Settings, write-only." actions={<RequireRole role={ADMIN_ROLES}><Button onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden />Add Provider</Button></RequireRole>} />
      <DataTable columns={columns} data={data ?? []} loading={isLoading} error={error ? (error as Error).message : null} getRowId={(r) => r.id} emptyTitle="No providers yet" emptyText="Add Shiprocket, Delhivery or a custom courier to start automating shipments." />
      <Modal open={adding} onOpenChange={setAdding} title="Add provider" description="You will enter the credentials on the next screen.">
        <div className="space-y-3">
          <Input label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={formErr ?? undefined} placeholder="e.g. Shiprocket main account" />
          <Select label="Type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as ProviderType })}><option value="SHIPROCKET">Shiprocket</option><option value="DELHIVERY">Delhivery</option><option value="CUSTOM">Custom courier (HTTP)</option></Select>
          <Input label="Priority" type="number" min={0} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} hint="Lower number = higher priority" />
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setAdding(false)}>Cancel</Button><Button loading={busy === "add"} disabled={busy === "add"} onClick={add}>Add provider</Button></div>
        </div>
      </Modal>
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Delete provider?" destructive confirmLabel="Delete" description={`Delete "${del?.name}" and its saved credentials? Providers that already have shipments cannot be deleted — disable them instead.`}
        onConfirm={async () => { if (del) await run("del", () => deleteProvider(del.id), "Provider deleted"); setDel(null); }} />
    </div>
  );
}
