"use client";

import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CheckCircle2, GripVertical, Pencil, Plus, Star, Trash2, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { CardsSkeleton, useRun } from "@/components/shipping/common";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Switch } from "@/components/ui/Switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { useAdminRole, WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import {
  CHECKOUT_METHODS, type DeliveryConfig, type GatewayStatus, getOverview, getPaymentReport, inr, type MethodCode, type PaymentMethod, reorderMethods, rupees,
  saveDelivery, saveGateways, setPrimary, testGateway, toPaise, updateMethod,
} from "@/lib/api/payments-delivery";
import { cn } from "@/lib/cn";
import { MethodEditor } from "./MethodEditor";

const GATEWAY_NAMES: Record<GatewayStatus["id"], string> = { razorpay: "Razorpay", cashfree: "Cashfree", payu: "PayU", ccavenue: "CCAvenue" };

export function PaymentsDeliveryView() {
  const overview = useSWR("payments-delivery", () => unwrap(getOverview()));
  return (
    <div className="space-y-4">
      <PageHeader title="Payments & Delivery" subtitle="Which payment options customers see, what they cost, and how delivery is charged. Checkout, orders and invoices all use these rules." />
      <Tabs defaultValue="methods">
        <TabsList>
          <TabsTrigger value="methods">Payment methods</TabsTrigger>
          <TabsTrigger value="delivery">Delivery charges</TabsTrigger>
          <TabsTrigger value="gateways">Gateways</TabsTrigger>
          <TabsTrigger value="reports">Reports</TabsTrigger>
        </TabsList>
        {overview.error ? <p className="card p-4 text-sm text-error">{(overview.error as Error).message}</p> : !overview.data ? <CardsSkeleton /> : <>
          <TabsContent value="methods"><MethodsPanel methods={overview.data.methods} refresh={() => overview.mutate()} /></TabsContent>
          <TabsContent value="delivery"><DeliveryPanel config={overview.data.delivery} activeZones={overview.data.activeZones} refresh={() => overview.mutate()} /></TabsContent>
          <TabsContent value="gateways"><GatewaysPanel gateways={overview.data.gateways} refresh={() => overview.mutate()} /></TabsContent>
        </>}
        <TabsContent value="reports"><ReportsPanel /></TabsContent>
      </Tabs>
    </div>
  );
}

// ── methods ────────────────────────────────────────────────────────────────────────────────────────────────────────────

function summary(m: PaymentMethod): string {
  const c = m.config as Record<string, number | string | null>;
  if (m.code === "COD") return c.feeType === "PERCENT" ? `Fee ${Number(c.feePercentBp) / 100}%` : Number(c.feeFlatPaise) ? `Fee ${inr(Number(c.feeFlatPaise))}` : "No fee";
  if (m.code === "PARTIAL_COD") return `Advance ${c.advanceType === "PERCENT" ? `${Number(c.advancePercentBp) / 100}%` : inr(Number(c.advanceFlatPaise))}`;
  if (m.code === "ONLINE") return c.prepaidDiscountType === "PERCENT" ? `Prepaid discount ${Number(c.prepaidDiscountPercentBp) / 100}%` : c.prepaidDiscountType === "FLAT" ? `Prepaid discount ${inr(Number(c.prepaidDiscountFlatPaise))}` : "No prepaid discount";
  if (m.code === "WALLET") return m.isEnabled ? "Customers can pay part or all of an order from their balance" : "Off — turn on, then set limits, top-ups and rewards in NutroPact Cash";
  return "Not available at checkout yet";
}

function MethodsPanel({ methods, refresh }: { methods: PaymentMethod[]; refresh: () => unknown }) {
  const { run, busy } = useRun(refresh);
  const { hasRole } = useAdminRole();
  const canWrite = hasRole(WRITE_ROLES);
  const [order, setOrder] = useState(methods);
  const [editing, setEditing] = useState<PaymentMethod | null>(null);
  useEffect(() => setOrder(methods), [methods]);
  const sensors = useSensors(useSensor(PointerSensor), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const onDragEnd = async ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = order.map((m) => m.code);
    const next = [...order];
    const [moved] = next.splice(ids.indexOf(active.id as MethodCode), 1);
    if (!moved) return;
    next.splice(ids.indexOf(over.id as MethodCode), 0, moved);
    setOrder(next);
    if (!(await run("reorder", () => reorderMethods(next.map((m) => m.code)), "Order saved"))) setOrder(methods);
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-zinc-500">Drag to change the order. The primary method is preselected and always shown first; exactly one enabled method is primary.</p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={order.map((m) => m.code)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2" aria-label="Payment methods">
            {order.map((m) => <MethodRow key={m.code} m={m} canWrite={canWrite} busy={busy}
              onToggle={(v) => run(`en-${m.code}`, () => updateMethod(m.code, { isEnabled: v }), v ? `${m.label} enabled` : `${m.label} disabled`)}
              onPrimary={() => run(`pr-${m.code}`, () => setPrimary(m.code), `${m.label} is now primary`)}
              onEdit={() => setEditing(m)} />)}
          </ul>
        </SortableContext>
      </DndContext>
      <MethodEditor method={editing} onClose={() => setEditing(null)} saving={busy === "edit"} onSave={async (patch) => !!(editing && (await run("edit", () => updateMethod(editing.code, patch), "Saved")))} />
    </div>
  );
}

function MethodRow({ m, canWrite, busy, onToggle, onPrimary, onEdit }: { m: PaymentMethod; canWrite: boolean; busy: string | null; onToggle: (v: boolean) => unknown; onPrimary: () => unknown; onEdit: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: m.code, disabled: !canWrite });
  const isWallet = m.code === "WALLET";   // a tender used on top of another method: configured on its own page, never primary
  const supported = CHECKOUT_METHODS.includes(m.code) || isWallet;
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} data-testid={`method-${m.code}`}
      className={cn("card flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap", isDragging && "z-10 shadow-lg", !m.isEnabled && "opacity-70")}>
      {canWrite && <button type="button" className="cursor-grab touch-none rounded p-1 text-zinc-400 hover:bg-zinc-100" aria-label={`Drag ${m.label}`} {...attributes} {...listeners}><GripVertical className="h-5 w-5" aria-hidden /></button>}
      {m.iconMedia?.url ? <img src={m.iconMedia.url} alt="" className="h-9 w-9 rounded object-contain" /> : <div className="h-9 w-9 rounded bg-zinc-100" aria-hidden />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-secondary">{m.label}</span>
          {m.isPrimary && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">Primary</span>}
          {!supported && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-500">Coming soon</span>}
          {isWallet && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-500" data-testid="wallet-tender">Used on top of another method</span>}
        </div>
        <p className="truncate text-xs text-zinc-500">{summary(m)}{m.minOrderPaise != null ? ` · min ${inr(m.minOrderPaise)}` : ""}{m.maxOrderPaise != null ? ` · max ${inr(m.maxOrderPaise)}` : ""}{m.blockedPincodes.length ? ` · ${m.blockedPincodes.length} blocked pincodes` : ""}</p>
      </div>
      <RequireRole role={WRITE_ROLES}>
        <div className="flex items-center gap-2">
          {m.isEnabled && !m.isPrimary && !isWallet && <Button variant="outline" size="sm" loading={busy === `pr-${m.code}`} disabled={!!busy} onClick={onPrimary}><Star className="h-4 w-4" aria-hidden />Set as primary</Button>}
          {supported && !isWallet && <Button variant="ghost" size="icon" aria-label={`Edit ${m.label}`} onClick={onEdit}><Pencil className="h-4 w-4" aria-hidden /></Button>}
          {isWallet && <Button asChild variant="outline" size="sm"><Link href="/wallet">Wallet settings</Link></Button>}
          <Switch checked={m.isEnabled} disabled={!supported || !!busy} onCheckedChange={onToggle} label={m.isEnabled ? "On" : "Off"} />
        </div>
      </RequireRole>
    </li>
  );
}

// ── delivery ───────────────────────────────────────────────────────────────────────────────────────────────────────────

function DeliveryPanel({ config, activeZones, refresh }: { config: DeliveryConfig; activeZones: number; refresh: () => unknown }) {
  const { run, busy } = useRun(refresh);
  const [c, setC] = useState(config);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setC(config), [config]);
  const set = (p: Partial<DeliveryConfig>) => setC({ ...c, ...p });
  const save = async () => {
    if (c.mode === "FREE_ABOVE" && !c.freeAbovePaise) return setErr("Enter the order value above which delivery is free");
    if (c.mode === "WEIGHT_SLABS" && !c.weightSlabs.length) return setErr("Add at least one weight slab");
    setErr(null);
    await run("delivery", () => saveDelivery({ ...c, weightSlabs: [...c.weightSlabs].sort((a, b) => a.upToGrams - b.upToGrams) }), "Delivery charges saved");
  };
  return (
    <div className="card max-w-3xl space-y-5 p-4 sm:p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Standard delivery charge" value={c.mode} onChange={(e) => set({ mode: e.target.value as DeliveryConfig["mode"] })}>
          <option value="FREE">Always free</option><option value="FLAT">Flat charge</option><option value="FREE_ABOVE">Free above an order value, else flat</option><option value="WEIGHT_SLABS">By weight (slabs)</option>
        </Select>
        {(c.mode === "FLAT" || c.mode === "FREE_ABOVE") && <Input label="Flat charge (₹)" inputMode="decimal" value={rupees(c.flatPaise)} onChange={(e) => set({ flatPaise: toPaise(e.target.value) ?? 0 })} />}
        {(c.mode === "FREE_ABOVE" || c.mode === "WEIGHT_SLABS") && <Input label="Free delivery above (₹)" inputMode="decimal" value={rupees(c.freeAbovePaise)} onChange={(e) => set({ freeAbovePaise: toPaise(e.target.value) })} hint="Cart and checkout show “Add ₹X more for free delivery”" placeholder={c.mode === "WEIGHT_SLABS" ? "Never free" : ""} />}
        <Input label="Delivery time text" value={c.defaultEtaText} onChange={(e) => set({ defaultEtaText: e.target.value })} maxLength={80} />
      </div>
      {c.mode === "WEIGHT_SLABS" && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-secondary">Weight slabs</p>
          {c.weightSlabs.map((s, i) => (
            <div key={i} className="flex items-end gap-2">
              <Input label={i ? undefined : "Up to (grams)"} inputMode="numeric" value={s.upToGrams || ""} onChange={(e) => set({ weightSlabs: c.weightSlabs.map((x, j) => (j === i ? { ...x, upToGrams: Math.round(Number(e.target.value)) } : x)) })} />
              <Input label={i ? undefined : "Charge (₹)"} inputMode="decimal" value={rupees(s.chargePaise)} onChange={(e) => set({ weightSlabs: c.weightSlabs.map((x, j) => (j === i ? { ...x, chargePaise: toPaise(e.target.value) ?? 0 } : x)) })} />
              <Button variant="ghost" size="icon" aria-label="Remove slab" onClick={() => set({ weightSlabs: c.weightSlabs.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4 text-error" aria-hidden /></Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => set({ weightSlabs: [...c.weightSlabs, { upToGrams: 0, chargePaise: 0 }] })}><Plus className="h-4 w-4" aria-hidden />Add slab</Button>
          <p className="text-xs text-zinc-500">Heavier than the last slab uses the last slab&apos;s charge.</p>
        </div>
      )}
      <div className="space-y-2 border-t border-zinc-100 pt-4">
        <Switch checked={c.useZones} onCheckedChange={(v) => set({ useZones: v })} label="Use zone-based charges where a zone matches" />
        <p className="text-xs text-zinc-500">{activeZones} active zone(s). Zones with their own charge, free-above value, ETA or COD flag override the rule above for their pincodes and states. <Link href="/shipping/zones" className="text-primary underline">Manage delivery zones</Link></p>
      </div>
      <div className="space-y-3 border-t border-zinc-100 pt-4">
        <Switch checked={c.express.enabled} onCheckedChange={(v) => set({ express: { ...c.express, enabled: v } })} label="Offer express delivery" />
        {c.express.enabled && <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Express extra charge (₹)" inputMode="decimal" value={rupees(c.express.extraPaise)} onChange={(e) => set({ express: { ...c.express, extraPaise: toPaise(e.target.value) ?? 0 } })} hint="Added on top of standard; zones can set their own express charge" />
          <Input label="Express time text" value={c.express.etaText} onChange={(e) => set({ express: { ...c.express, etaText: e.target.value } })} maxLength={80} />
        </div>}
      </div>
      {err && <p className="text-sm text-error" role="alert">{err}</p>}
      <RequireRole role={WRITE_ROLES}><div className="flex justify-end"><Button loading={busy === "delivery"} disabled={!!busy} onClick={save}>Save delivery charges</Button></div></RequireRole>
    </div>
  );
}

// ── gateways ───────────────────────────────────────────────────────────────────────────────────────────────────────────

function GatewaysPanel({ gateways, refresh }: { gateways: GatewayStatus[]; refresh: () => unknown }) {
  const { run, busy } = useRun(refresh);
  const { addToast } = useToast();
  const [active, setActive] = useState(gateways.find((g) => g.active)?.id ?? "razorpay");
  const [fallback, setFallback] = useState<string>(gateways.find((g) => g.fallback)?.id ?? "none");
  useEffect(() => { setActive(gateways.find((g) => g.active)?.id ?? "razorpay"); setFallback(gateways.find((g) => g.fallback)?.id ?? "none"); }, [gateways]);
  const test = async (id: string) => {
    const r = await run(`t-${id}`, () => testGateway(id), "Test finished");
    if (r) addToast(r.ok ? `${GATEWAY_NAMES[id as GatewayStatus["id"]]}: connection OK` : `${GATEWAY_NAMES[id as GatewayStatus["id"]]}: ${r.message ?? "failed"}`, r.ok ? "success" : "error");
  };
  return (
    <div className="max-w-3xl space-y-4">
      <div className="card space-y-3 p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Active gateway" value={active} onChange={(e) => setActive(e.target.value as GatewayStatus["id"])}>{gateways.map((g) => <option key={g.id} value={g.id}>{GATEWAY_NAMES[g.id]}{g.configured ? "" : " (keys missing)"}</option>)}</Select>
          <Select label="Fallback gateway (optional)" value={fallback} onChange={(e) => setFallback(e.target.value)}>
            <option value="none">None</option>
            {gateways.filter((g) => g.id !== active).map((g) => <option key={g.id} value={g.id}>{GATEWAY_NAMES[g.id]}{g.configured ? "" : " (keys missing)"}</option>)}
          </Select>
        </div>
        <p className="text-xs text-zinc-500">If the active gateway has no keys or can&apos;t create the payment, checkout tries the fallback. Keys are entered only in <Link href="/integrations" className="text-primary underline">Integrations</Link> (encrypted).</p>
        <RequireRole role={WRITE_ROLES}><div className="flex justify-end"><Button loading={busy === "gw"} disabled={!!busy || fallback === active} onClick={() => run("gw", () => saveGateways(active, fallback), "Gateways saved")}>Save gateways</Button></div></RequireRole>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {gateways.map((g) => (
          <li key={g.id} className="card flex items-center gap-3 p-3" data-testid={`gateway-${g.id}`}>
            {g.configured ? <CheckCircle2 className="h-5 w-5 text-success" aria-hidden /> : <XCircle className="h-5 w-5 text-error" aria-hidden />}
            <div className="flex-1">
              <p className="font-semibold text-secondary">{GATEWAY_NAMES[g.id]} {g.active && <span className="text-xs font-normal text-primary">· active</span>}{g.fallback && <span className="text-xs font-normal text-zinc-500">· fallback</span>}</p>
              <p className="text-xs text-zinc-500">{g.configured ? "Keys saved" : "Keys missing"}</p>
            </div>
            <RequireRole role={WRITE_ROLES}><Button variant="outline" size="sm" loading={busy === `t-${g.id}`} disabled={!!busy} onClick={() => test(g.id)}>Test connection</Button></RequireRole>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── reports ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const METHOD_NAMES: Record<string, string> = { PREPAID: "Online (prepaid)", COD: "Cash on delivery", PARTIAL_COD: "Partial COD" };
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

function ReportsPanel() {
  const [from, setFrom] = useState(isoDay(new Date(Date.now() - 30 * 86_400_000)));
  const [to, setTo] = useState(isoDay(new Date()));
  const r = useSWR(["pd-report", from, to], () => unwrap(getPaymentReport(new Date(from).toISOString(), new Date(`${to}T23:59:59`).toISOString())));
  const d = r.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-44"><Input label="From" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="w-44"><Input label="To" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
      </div>
      {r.error ? <p className="text-sm text-error">{(r.error as Error).message}</p> : !d ? <CardsSkeleton n={1} /> : <>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="card p-4"><p className="text-xs text-zinc-500">COD fee collected (delivered)</p><p className="text-2xl font-bold text-secondary">{inr(d.codFeeCollectedPaise)}</p></div>
          <div className="card p-4"><p className="text-xs text-zinc-500">Cash collected on delivery</p><p className="text-2xl font-bold text-secondary">{inr(d.codCollectedOnDeliveryPaise)}</p></div>
          <div className="card p-4"><p className="text-xs text-zinc-500">Delivered COD / partial orders</p><p className="text-2xl font-bold text-secondary">{d.deliveredCodOrders}</p></div>
        </div>
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-zinc-50 text-left text-xs uppercase text-zinc-500"><tr><th className="p-3">Method</th><th className="p-3 text-right">Orders</th><th className="p-3 text-right">Share</th><th className="p-3 text-right">Revenue</th><th className="p-3 text-right">COD fees</th><th className="p-3 text-right">Prepaid discounts</th><th className="p-3 text-right">Advances</th><th className="p-3 text-right">Due on delivery</th></tr></thead>
            <tbody>
              {d.rows.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-zinc-500">No orders in this period</td></tr>}
              {d.rows.map((x) => (
                <tr key={x.method} className="border-t border-zinc-100">
                  <td className="p-3 font-medium">{METHOD_NAMES[x.method] ?? x.method}</td><td className="p-3 text-right">{x.orders}</td><td className="p-3 text-right">{d.shareOfOrders[x.method] ?? 0}%</td>
                  <td className="p-3 text-right">{inr(x.revenuePaise)}</td><td className="p-3 text-right">{inr(x.codFeePaise)}</td><td className="p-3 text-right">{inr(x.prepaidDiscountPaise)}</td>
                  <td className="p-3 text-right">{inr(x.advancePaise)}</td><td className="p-3 text-right">{inr(x.dueOnDeliveryPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-zinc-500">Cancelled orders are excluded. “COD fee collected” counts only delivered orders.</p>
      </>}
    </div>
  );
}
