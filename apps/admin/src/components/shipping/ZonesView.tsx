"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { ADMIN_ROLES, WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { createZone, deleteZone, getShippingSettings, listZones, updateShippingSettings, type Zone } from "@/lib/api/shipping";
import { useRun } from "./common";

export function ZonesView() {
  const zones = useSWR("shipping-zones", () => unwrap(listZones()));
  const settings = useSWR("shipping-settings", () => unwrap(getShippingSettings()));
  const { run, busy } = useRun(() => { zones.mutate(); settings.mutate(); });
  const [sla, setSla] = useState("");
  useEffect(() => { if (settings.data) setSla(String(settings.data.default_sla_days)); }, [settings.data]);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", zoneType: "METRO" as Zone["zoneType"], pincodeFrom: "", pincodeTo: "", maxDeliveryDays: "3" });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [del, setDel] = useState<Zone | null>(null);

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = "Required";
    if (!/^\d{6}$/.test(f.pincodeFrom)) e.pincodeFrom = "6 digits";
    if (!/^\d{6}$/.test(f.pincodeTo)) e.pincodeTo = "6 digits";
    if (!e.pincodeFrom && !e.pincodeTo && f.pincodeFrom > f.pincodeTo) e.pincodeTo = "Must be ≥ from";
    if (!(Number(f.maxDeliveryDays) >= 1)) e.maxDeliveryDays = "At least 1";
    setErrs(e);
    if (Object.keys(e).length) return;
    if (await run("add", () => createZone({ name: f.name.trim(), zoneType: f.zoneType, pincodeFrom: f.pincodeFrom, pincodeTo: f.pincodeTo, maxDeliveryDays: Number(f.maxDeliveryDays) }), "Zone added")) { setOpen(false); setF({ ...f, name: "", pincodeFrom: "", pincodeTo: "" }); }
  };

  const columns: ColumnDef<Zone, any>[] = [ // eslint-disable-line @typescript-eslint/no-explicit-any
    { header: "Zone name", accessorKey: "name" }, { header: "Type", accessorKey: "zoneType" },
    { header: "Pincode range", id: "r", cell: ({ row }) => `${row.original.pincodeFrom} – ${row.original.pincodeTo}` },
    { header: "Max delivery days", accessorKey: "maxDeliveryDays" },
    { header: "", id: "x", enableSorting: false, cell: ({ row }) => <RequireRole role={WRITE_ROLES}><Button variant="ghost" size="icon" aria-label={`Delete ${row.original.name}`} onClick={() => setDel(row.original)}><Trash2 className="h-4 w-4 text-error" aria-hidden /></Button></RequireRole> },
  ];
  const slaNum = Number(sla);
  return (
    <div className="space-y-4">
      <PageHeader title="Delivery zones" subtitle="The SLA for a pincode decides which couriers are acceptable." actions={<RequireRole role={WRITE_ROLES}><Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" aria-hidden />Add Zone</Button></RequireRole>} />
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <div className="w-48"><Input label="Default SLA (days)" type="number" min={1} value={sla} onChange={(e) => setSla(e.target.value)} disabled={settings.isLoading} /></div>
        <RequireRole role={ADMIN_ROLES}><Button loading={busy === "sla"} disabled={busy === "sla" || !Number.isInteger(slaNum) || slaNum < 1 || slaNum === settings.data?.default_sla_days} onClick={() => run("sla", () => updateShippingSettings({ default_sla_days: slaNum }), "Default SLA saved")}>Save</Button></RequireRole>
        <p className="pb-2 text-sm text-zinc-500">Pincodes not covered by any zone use this default.</p>
      </div>
      <DataTable columns={columns} data={zones.data ?? []} loading={zones.isLoading} error={zones.error ? (zones.error as Error).message : null} getRowId={(r) => r.id} emptyTitle="No zones yet" emptyText="Every pincode currently uses the default SLA." />
      <Modal open={open} onOpenChange={setOpen} title="Add zone" description="Pincode range is inclusive.">
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><Input label="Zone name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={errs.name} placeholder="Delhi NCR" /></div>
          <Select label="Type" value={f.zoneType} onChange={(e) => setF({ ...f, zoneType: e.target.value as Zone["zoneType"] })}><option value="METRO">Metro</option><option value="TIER2">Tier 2</option><option value="TIER3">Tier 3</option><option value="REST">Rest of India</option></Select>
          <Input label="Max delivery days" type="number" min={1} value={f.maxDeliveryDays} onChange={(e) => setF({ ...f, maxDeliveryDays: e.target.value })} error={errs.maxDeliveryDays} />
          <Input label="Pincode from" inputMode="numeric" maxLength={6} value={f.pincodeFrom} onChange={(e) => setF({ ...f, pincodeFrom: e.target.value })} error={errs.pincodeFrom} />
          <Input label="Pincode to" inputMode="numeric" maxLength={6} value={f.pincodeTo} onChange={(e) => setF({ ...f, pincodeTo: e.target.value })} error={errs.pincodeTo} />
          <div className="col-span-2 flex justify-end gap-2"><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy === "add"} disabled={busy === "add"} onClick={submit}>Add zone</Button></div>
        </div>
      </Modal>
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Delete zone?" destructive confirmLabel="Delete" description={`Pincodes in "${del?.name}" will fall back to the default SLA.`} onConfirm={async () => { if (del) await run("del", () => deleteZone(del.id), "Zone deleted"); setDel(null); }} />
    </div>
  );
}
