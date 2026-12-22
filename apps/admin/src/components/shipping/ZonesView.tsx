"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Plus, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { Input, Select, Textarea } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Switch } from "@/components/ui/Switch";
import { ADMIN_ROLES, WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { inr, rupees, toPaise } from "@/lib/api/payments-delivery";
import { createZone, deleteZone, getShippingSettings, importZones, listZones, updateShippingSettings, updateZone, type Zone, type ZoneImportResult } from "@/lib/api/shipping";
import { useRun } from "./common";

const EMPTY = { name: "", zoneType: "METRO" as Zone["zoneType"], pincodeFrom: "", pincodeTo: "", pincodes: "", states: "", maxDeliveryDays: "3", priority: "0", isActive: true, standard: "", express: "", freeAbove: "", eta: "", expressEta: "", cod: true };
type Form = typeof EMPTY;
const formOf = (z: Zone): Form => ({
  name: z.name, zoneType: z.zoneType, pincodeFrom: z.pincodeFrom ?? "", pincodeTo: z.pincodeTo ?? "", pincodes: z.pincodes.join(", "), states: z.states.join(", "),
  maxDeliveryDays: String(z.maxDeliveryDays), priority: String(z.priority), isActive: z.isActive, standard: rupees(z.standardChargePaise), express: rupees(z.expressChargePaise),
  freeAbove: rupees(z.freeAbovePaise), eta: z.etaText ?? "", expressEta: z.expressEtaText ?? "", cod: z.codAvailable,
});
const SAMPLE = `name,zone_type,pincodes,states,standard_charge,express_charge,free_above,eta,express_eta,cod,max_delivery_days,priority
Delhi NCR,METRO,110001-110099;201301,,0,99,,Delivered in 1-2 days,Next day,yes,2,10
North East,REST,,Assam;Tripura;Manipur,99,,1499,Delivered in 6-8 days,,no,8,0`;

/** Coverage: one line summary of what a zone matches. */
const coverage = (z: Zone) => [z.pincodeFrom && z.pincodeTo ? `${z.pincodeFrom}–${z.pincodeTo}` : null, z.pincodes.length ? `${z.pincodes.length} pincode${z.pincodes.length === 1 ? "" : "s"}` : null, z.states.length ? z.states.join(", ") : null].filter(Boolean).join(" · ") || "—";

export function ZonesView() {
  const zones = useSWR("shipping-zones", () => unwrap(listZones()));
  const settings = useSWR("shipping-settings", () => unwrap(getShippingSettings()));
  const { run, busy } = useRun(() => { zones.mutate(); settings.mutate(); });
  const [sla, setSla] = useState("");
  useEffect(() => { if (settings.data) setSla(String(settings.data.default_sla_days)); }, [settings.data]);
  const [editing, setEditing] = useState<Zone | "new" | null>(null);
  const [f, setF] = useState<Form>(EMPTY);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [del, setDel] = useState<Zone | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const open = (z: Zone | "new") => { setEditing(z); setF(z === "new" ? EMPTY : formOf(z)); setErrs({}); };
  const list = (s: string) => s.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = "Required";
    const hasRange = !!(f.pincodeFrom || f.pincodeTo);
    if (hasRange) {
      if (!/^\d{6}$/.test(f.pincodeFrom)) e.pincodeFrom = "6 digits";
      if (!/^\d{6}$/.test(f.pincodeTo)) e.pincodeTo = "6 digits";
      if (!e.pincodeFrom && !e.pincodeTo && f.pincodeFrom > f.pincodeTo) e.pincodeTo = "Must be ≥ from";
    }
    const pins = list(f.pincodes);
    if (pins.some((p) => !/^\d{6}$/.test(p))) e.pincodes = "Each pincode must be 6 digits";
    const states = f.states.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
    if (!hasRange && !pins.length && !states.length) e.pincodes = "Add a pincode range, pincodes or states";
    if (!(Number(f.maxDeliveryDays) >= 1)) e.maxDeliveryDays = "At least 1";
    for (const k of ["standard", "express", "freeAbove"] as const) if (f[k] && !(Number(f[k]) >= 0)) e[k] = "Enter an amount";
    setErrs(e);
    if (Object.keys(e).length) return;
    const body = {
      name: f.name.trim(), zoneType: f.zoneType, pincodeFrom: hasRange ? f.pincodeFrom : null, pincodeTo: hasRange ? f.pincodeTo : null, pincodes: pins, states,
      maxDeliveryDays: Number(f.maxDeliveryDays), priority: Math.round(Number(f.priority) || 0), isActive: f.isActive,
      standardChargePaise: toPaise(f.standard), expressChargePaise: toPaise(f.express), freeAbovePaise: toPaise(f.freeAbove),
      etaText: f.eta.trim() || null, expressEtaText: f.expressEta.trim() || null, codAvailable: f.cod,
    };
    const ok = editing === "new" ? await run("save", () => createZone(body), "Zone added") : editing && await run("save", () => updateZone(editing.id, body), "Zone saved");
    if (ok) setEditing(null);
  };

  const columns: ColumnDef<Zone, any>[] = [ // eslint-disable-line @typescript-eslint/no-explicit-any
    { header: "Zone", accessorKey: "name", cell: ({ row }) => <div><p className="font-medium">{row.original.name}</p><p className="text-xs text-zinc-500">{row.original.zoneType}{row.original.isActive ? "" : " · inactive"}</p></div> },
    { header: "Covers", id: "c", cell: ({ row }) => <span className="line-clamp-2 max-w-[18rem] text-sm">{coverage(row.original)}</span> },
    { header: "Charge", id: "ch", cell: ({ row }) => row.original.standardChargePaise == null ? <span className="text-zinc-400">Global rule</span> : row.original.standardChargePaise ? inr(row.original.standardChargePaise) : "Free" },
    { header: "Free above", id: "fa", cell: ({ row }) => row.original.freeAbovePaise == null ? "—" : inr(row.original.freeAbovePaise) },
    { header: "ETA", id: "eta", cell: ({ row }) => row.original.etaText ?? `${row.original.maxDeliveryDays} days` },
    { header: "COD", id: "cod", cell: ({ row }) => (row.original.codAvailable ? "Yes" : <span className="text-error">No</span>) },
    { header: "Priority", accessorKey: "priority" },
    { header: "", id: "x", enableSorting: false, cell: ({ row }) => <RequireRole role={WRITE_ROLES}><div className="flex"><Button variant="ghost" size="icon" aria-label={`Edit ${row.original.name}`} onClick={() => open(row.original)}><Pencil className="h-4 w-4" aria-hidden /></Button><Button variant="ghost" size="icon" aria-label={`Delete ${row.original.name}`} onClick={() => setDel(row.original)}><Trash2 className="h-4 w-4 text-error" aria-hidden /></Button></div></RequireRole> },
  ];
  const slaNum = Number(sla);
  return (
    <div className="space-y-4">
      <PageHeader title="Delivery zones" subtitle="Pincode / state groups with their own delivery charge, ETA and COD availability. The SLA also decides which couriers are acceptable."
        actions={<RequireRole role={WRITE_ROLES}><div className="flex gap-2"><Button variant="outline" onClick={() => setImportOpen(true)}><Upload className="h-4 w-4" aria-hidden />Import CSV</Button><Button onClick={() => open("new")}><Plus className="h-4 w-4" aria-hidden />Add Zone</Button></div></RequireRole>} />
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <div className="w-48"><Input label="Default SLA (days)" type="number" min={1} value={sla} onChange={(e) => setSla(e.target.value)} disabled={settings.isLoading} /></div>
        <RequireRole role={ADMIN_ROLES}><Button loading={busy === "sla"} disabled={busy === "sla" || !Number.isInteger(slaNum) || slaNum < 1 || slaNum === settings.data?.default_sla_days} onClick={() => run("sla", () => updateShippingSettings({ default_sla_days: slaNum }), "Default SLA saved")}>Save</Button></RequireRole>
        <p className="pb-2 text-sm text-zinc-500">Pincodes not covered by any zone use this SLA and the global delivery rule. Zone charges apply when “Use zone-based charges” is on in <Link href="/settings/payments-delivery" className="text-primary underline">Payments & Delivery</Link>. Match order: exact pincode → range → state, then priority.</p>
      </div>
      <DataTable columns={columns} data={zones.data ?? []} loading={zones.isLoading} error={zones.error ? (zones.error as Error).message : null} getRowId={(r) => r.id} emptyTitle="No zones yet" emptyText="Every pincode currently uses the default SLA and the global delivery rule." />

      <Modal open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={editing === "new" ? "Add zone" : "Edit zone"} description="A zone can match a pincode range, a list of pincodes, states, or any mix." className="max-w-2xl">
        <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><Input label="Zone name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={errs.name} placeholder="Delhi NCR" /></div>
            <Select label="Type" value={f.zoneType} onChange={(e) => setF({ ...f, zoneType: e.target.value as Zone["zoneType"] })}><option value="METRO">Metro</option><option value="TIER2">Tier 2</option><option value="TIER3">Tier 3</option><option value="REST">Rest of India</option></Select>
            <Input label="Max delivery days (SLA)" type="number" min={1} value={f.maxDeliveryDays} onChange={(e) => setF({ ...f, maxDeliveryDays: e.target.value })} error={errs.maxDeliveryDays} />
            <Input label="Pincode from" inputMode="numeric" maxLength={6} value={f.pincodeFrom} onChange={(e) => setF({ ...f, pincodeFrom: e.target.value })} error={errs.pincodeFrom} hint="Optional range (inclusive)" />
            <Input label="Pincode to" inputMode="numeric" maxLength={6} value={f.pincodeTo} onChange={(e) => setF({ ...f, pincodeTo: e.target.value })} error={errs.pincodeTo} />
            <div className="sm:col-span-2"><Textarea label="Pincodes" rows={2} value={f.pincodes} onChange={(e) => setF({ ...f, pincodes: e.target.value })} error={errs.pincodes} hint="Comma or new line separated. An exact pincode beats any range." /></div>
            <div className="sm:col-span-2"><Input label="States" value={f.states} onChange={(e) => setF({ ...f, states: e.target.value })} hint="Comma separated, e.g. Assam, Tripura" /></div>
          </div>
          <div className="grid gap-3 border-t border-zinc-100 pt-4 sm:grid-cols-3">
            <Input label="Standard charge (₹)" inputMode="decimal" value={f.standard} onChange={(e) => setF({ ...f, standard: e.target.value })} error={errs.standard} placeholder="Global rule" />
            <Input label="Express charge (₹)" inputMode="decimal" value={f.express} onChange={(e) => setF({ ...f, express: e.target.value })} error={errs.express} placeholder="Global rule" />
            <Input label="Free above (₹)" inputMode="decimal" value={f.freeAbove} onChange={(e) => setF({ ...f, freeAbove: e.target.value })} error={errs.freeAbove} placeholder="Global rule" />
            <Input label="ETA text" value={f.eta} onChange={(e) => setF({ ...f, eta: e.target.value })} placeholder="Delivered in 2-3 days" maxLength={80} />
            <Input label="Express ETA text" value={f.expressEta} onChange={(e) => setF({ ...f, expressEta: e.target.value })} placeholder="Next day" maxLength={80} />
            <Input label="Priority" type="number" min={0} max={1000} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} hint="Higher wins when zones overlap" />
          </div>
          <div className="flex flex-wrap gap-6 border-t border-zinc-100 pt-4">
            <Switch checked={f.cod} onCheckedChange={(v) => setF({ ...f, cod: v })} label="COD available in this zone" />
            <Switch checked={f.isActive} onCheckedChange={(v) => setF({ ...f, isActive: v })} label="Active" />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2 border-t border-zinc-100 pt-4"><Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button loading={busy === "save"} disabled={busy === "save"} onClick={submit}>{editing === "new" ? "Add zone" : "Save zone"}</Button></div>
      </Modal>

      <ImportModal open={importOpen} onOpenChange={setImportOpen} onDone={() => zones.mutate()} />
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Delete zone?" destructive confirmLabel="Delete" description={`Pincodes in "${del?.name}" will fall back to the default SLA and the global delivery rule.`} onConfirm={async () => { if (del) await run("del", () => deleteZone(del.id), "Zone deleted"); setDel(null); }} />
    </div>
  );
}

/** CSV import: preview (dry run) first, then apply. Nothing is written while the file has errors. */
function ImportModal({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => unknown }) {
  const { run, busy } = useRun();
  const [csv, setCsv] = useState("");
  const [res, setRes] = useState<ZoneImportResult | null>(null);
  useEffect(() => { if (!open) { setCsv(""); setRes(null); } }, [open]);
  const preview = async () => setRes(await run("dry", () => importZones(csv, true), "Preview ready"));
  const apply = async () => { const r = await run("apply", () => importZones(csv, false), "Zones imported"); if (r?.applied) { await onDone(); onOpenChange(false); } else if (r) setRes(r); };
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Import zones from CSV" description="Rows are matched by zone name: existing zones are updated, new names are created." className="max-w-3xl">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input type="file" accept=".csv,text/csv" aria-label="CSV file" className="text-sm" onChange={async (e) => { const file = e.target.files?.[0]; if (file) { setCsv(await file.text()); setRes(null); } }} />
          <Button variant="ghost" size="sm" onClick={() => { setCsv(SAMPLE); setRes(null); }}>Use sample</Button>
        </div>
        <Textarea label="CSV" rows={6} value={csv} onChange={(e) => { setCsv(e.target.value); setRes(null); }} className="font-mono text-xs"
          hint="Columns: name, zone_type, pincodes (110001-110099;201301), states (Assam;Tripura), standard_charge, express_charge, free_above (₹), eta, express_eta, cod (yes/no), max_delivery_days, priority" />
        {res && (
          <div className="space-y-2">
            {res.errors.length > 0 && <ul className="max-h-32 overflow-y-auto rounded border border-error/30 bg-error/5 p-2 text-sm text-error" role="alert">{res.errors.map((e, i) => <li key={i}>Line {e.line}: {e.message}</li>)}</ul>}
            <div className="max-h-48 overflow-auto rounded border border-zinc-200">
              <table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-2">Zone</th><th className="p-2">Action</th><th className="p-2">Pincodes</th><th className="p-2">States</th><th className="p-2">Charge</th><th className="p-2">COD</th></tr></thead>
                <tbody>{res.preview.map((p) => <tr key={p.name} className="border-t border-zinc-100"><td className="p-2">{p.name}</td><td className="p-2">{p.action}</td><td className="p-2">{p.pincodes}</td><td className="p-2">{p.states.join(", ")}</td><td className="p-2">{p.standardChargePaise == null ? "Global" : inr(p.standardChargePaise)}</td><td className="p-2">{p.codAvailable ? "Yes" : "No"}</td></tr>)}</tbody>
              </table>
            </div>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" loading={busy === "dry"} disabled={!csv.trim() || !!busy} onClick={preview}>Preview</Button>
          <Button loading={busy === "apply"} disabled={!res || res.errors.length > 0 || !!busy} onClick={apply}>Import {res ? res.preview.length : ""} zone(s)</Button>
        </div>
      </div>
    </Modal>
  );
}
