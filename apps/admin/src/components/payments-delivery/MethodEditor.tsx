"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { MediaField, type MediaValue } from "@/components/media/MediaField";
import { CategoryPicker, MultiSelect, ProductPicker } from "@/components/promotions/shared";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { Switch } from "@/components/ui/Switch";
import { unwrap } from "@/lib/api/client";
import { type CodConfig, type MethodPatch, type OnlineConfig, type PartialCodConfig, type PaymentMethod, rupees, toPaise } from "@/lib/api/payments-delivery";
import { listSegments } from "@/lib/api/segments";

/** Comma / newline separated list ↔ array. */
const toList = (s: string) => s.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
const fromList = (a: string[]) => a.join(", ");
const pct = (bp: number) => String(bp / 100);
const bpOf = (s: string) => Math.round(Number(s || 0) * 100);

interface Draft {
  label: string; description: string; icon: MediaValue; minOrder: string; maxOrder: string;
  allowedPincodes: string; blockedPincodes: string; allowedStates: string; blockedStates: string;
  blockedSegmentIds: string[]; excludedCategoryIds: string[]; excludedProductIds: string[];
  config: Record<string, unknown>;
}

const draftOf = (m: PaymentMethod): Draft => ({
  label: m.label, description: m.description ?? "", icon: m.iconMediaId ? { mediaId: m.iconMediaId, media: m.iconMedia ?? undefined } : {},
  minOrder: rupees(m.minOrderPaise), maxOrder: rupees(m.maxOrderPaise),
  allowedPincodes: fromList(m.allowedPincodes), blockedPincodes: fromList(m.blockedPincodes), allowedStates: m.allowedStates.join(", "), blockedStates: m.blockedStates.join(", "),
  blockedSegmentIds: m.blockedSegmentIds, excludedCategoryIds: m.excludedCategoryIds, excludedProductIds: m.excludedProductIds, config: { ...m.config },
});

/** Edit one payment method: label, icon, eligibility and its own settings (COD fee, partial advance, prepaid discount). */
export function MethodEditor({ method, onClose, onSave, saving }: { method: PaymentMethod | null; onClose: () => void; onSave: (patch: MethodPatch) => Promise<boolean>; saving: boolean }) {
  const [d, setD] = useState<Draft | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  useEffect(() => { setD(method ? draftOf(method) : null); setErrs({}); }, [method]);
  const segments = useSWR(method ? "pd-segments" : null, () => unwrap(listSegments()), { revalidateOnFocus: false });
  const segLabels = useMemo(() => Object.fromEntries((segments.data ?? []).map((s) => [s.id, s.name])), [segments.data]);
  if (!method || !d) return null;
  const set = (p: Partial<Draft>) => setD({ ...d, ...p });
  const cfg = <T,>() => d.config as T;
  const setCfg = (p: Record<string, unknown>) => set({ config: { ...d.config, ...p } });

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!d.label.trim()) e.label = "Required";
    const min = toPaise(d.minOrder), max = toPaise(d.maxOrder);
    if (min != null && !(min >= 0)) e.minOrder = "Enter an amount";
    if (max != null && !(max >= 0)) e.maxOrder = "Enter an amount";
    if (min != null && max != null && min > max) e.maxOrder = "Must be ≥ minimum";
    for (const k of ["allowedPincodes", "blockedPincodes"] as const) if (toList(d[k]).some((p) => !/^\d{6}$/.test(p))) e[k] = "Each pincode must be 6 digits";
    setErrs(e);
    if (Object.keys(e).length) return;
    const ok = await onSave({
      label: d.label.trim(), description: d.description.trim() || null, iconMediaId: d.icon.mediaId ?? null,
      minOrderPaise: min, maxOrderPaise: max,
      allowedPincodes: toList(d.allowedPincodes), blockedPincodes: toList(d.blockedPincodes),
      allowedStates: d.allowedStates.split(",").map((s) => s.trim()).filter(Boolean), blockedStates: d.blockedStates.split(",").map((s) => s.trim()).filter(Boolean),
      blockedSegmentIds: d.blockedSegmentIds, excludedCategoryIds: d.excludedCategoryIds, excludedProductIds: d.excludedProductIds,
      config: d.config,
    });
    if (ok) onClose();
  };

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={`Edit ${method.label}`} description="Customers who don't meet these rules see the method greyed out with the reason." className="max-w-2xl">
      <div className="max-h-[70vh] space-y-5 overflow-y-auto pr-1">
        <section className="grid gap-3 sm:grid-cols-2">
          <Input label="Label at checkout" value={d.label} onChange={(e) => set({ label: e.target.value })} error={errs.label} maxLength={60} />
          <Input label="Short description" value={d.description} onChange={(e) => set({ description: e.target.value })} maxLength={200} placeholder="e.g. UPI, cards, netbanking" hint={method.code === "PARTIAL_COD" ? "{amount} is replaced with the advance, e.g. “Pay {amount} now, rest on delivery”" : undefined} />
          <div className="sm:col-span-2"><MediaField label="Icon (optional)" value={d.icon} onChange={(v) => set({ icon: v })} hint="Square image, shown next to the label" /></div>
        </section>

        {method.code === "COD" && <CodFields c={cfg<CodConfig>()} set={setCfg} />}
        {method.code === "PARTIAL_COD" && <PartialFields c={cfg<PartialCodConfig>()} set={setCfg} />}
        {method.code === "ONLINE" && <OnlineFields c={cfg<OnlineConfig>()} set={setCfg} />}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-secondary">Eligibility</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Minimum order (₹)" inputMode="decimal" value={d.minOrder} onChange={(e) => set({ minOrder: e.target.value })} error={errs.minOrder} placeholder="No minimum" />
            <Input label="Maximum order (₹)" inputMode="decimal" value={d.maxOrder} onChange={(e) => set({ maxOrder: e.target.value })} error={errs.maxOrder} placeholder="No maximum" />
            <Textarea label="Only these pincodes" rows={2} value={d.allowedPincodes} onChange={(e) => set({ allowedPincodes: e.target.value })} error={errs.allowedPincodes} hint="Leave empty for all" />
            <Textarea label="Blocked pincodes" rows={2} value={d.blockedPincodes} onChange={(e) => set({ blockedPincodes: e.target.value })} error={errs.blockedPincodes} hint="Comma or new line separated" />
            <Input label="Only these states" value={d.allowedStates} onChange={(e) => set({ allowedStates: e.target.value })} hint="Comma separated, leave empty for all" />
            <Input label="Blocked states" value={d.blockedStates} onChange={(e) => set({ blockedStates: e.target.value })} hint="Comma separated" />
          </div>
          <MultiSelect label="Blocked customer segments (e.g. RTO-flagged)" value={d.blockedSegmentIds} onChange={(ids) => set({ blockedSegmentIds: ids })} labels={segLabels} placeholder="Search segments…"
            search={async (q) => (segments.data ?? []).filter((s) => s.name.toLowerCase().includes(q.toLowerCase())).map((s) => ({ id: s.id, label: s.name }))} />
          <CategoryPicker label="Not available for these categories" value={d.excludedCategoryIds} onChange={(ids) => set({ excludedCategoryIds: ids })} />
          <ProductPicker label="Not available for these products" value={d.excludedProductIds} onChange={(ids) => set({ excludedProductIds: ids })} />
        </section>
      </div>
      <div className="mt-4 flex justify-end gap-2 border-t border-zinc-100 pt-4">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button loading={saving} disabled={saving} onClick={submit}>Save</Button>
      </div>
    </Modal>
  );
}

function CodFields({ c, set }: { c: CodConfig; set: (p: Record<string, unknown>) => void }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-secondary">COD handling fee</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Fee type" value={c.feeType} onChange={(e) => set({ feeType: e.target.value })}><option value="FLAT">Flat amount</option><option value="PERCENT">Percent of order</option></Select>
        {c.feeType === "FLAT"
          ? <Input label="Fee (₹)" inputMode="decimal" value={rupees(c.feeFlatPaise)} onChange={(e) => set({ feeFlatPaise: toPaise(e.target.value) ?? 0 })} hint="0 = no fee" />
          : <Input label="Fee (%)" inputMode="decimal" value={pct(c.feePercentBp)} onChange={(e) => set({ feePercentBp: bpOf(e.target.value) })} />}
        {c.feeType === "PERCENT" && <>
          <Input label="Minimum fee (₹)" inputMode="decimal" value={rupees(c.feeMinPaise)} onChange={(e) => set({ feeMinPaise: toPaise(e.target.value) })} placeholder="No minimum" />
          <Input label="Maximum fee (₹)" inputMode="decimal" value={rupees(c.feeMaxPaise)} onChange={(e) => set({ feeMaxPaise: toPaise(e.target.value) })} placeholder="No cap" />
        </>}
        <Input label="Line label" value={c.feeLabel} onChange={(e) => set({ feeLabel: e.target.value })} maxLength={60} />
        <Input label="COD orders per customer per day" inputMode="numeric" value={c.dailyCapPerCustomer ?? ""} onChange={(e) => set({ dailyCapPerCustomer: e.target.value ? Math.max(1, Math.round(Number(e.target.value))) : null })} placeholder="No limit" />
      </div>
      <p className="text-xs text-zinc-500">COD orders still go through the Unconfirmed COD WhatsApp / OTP confirmation before they ship.</p>
    </section>
  );
}

function PartialFields({ c, set }: { c: PartialCodConfig; set: (p: Record<string, unknown>) => void }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-secondary">Advance paid online</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Advance type" value={c.advanceType} onChange={(e) => set({ advanceType: e.target.value })}><option value="FLAT">Flat amount</option><option value="PERCENT">Percent of order</option></Select>
        {c.advanceType === "FLAT"
          ? <Input label="Advance (₹)" inputMode="decimal" value={rupees(c.advanceFlatPaise)} onChange={(e) => set({ advanceFlatPaise: toPaise(e.target.value) ?? 0 })} />
          : <Input label="Advance (%)" inputMode="decimal" value={pct(c.advancePercentBp)} onChange={(e) => set({ advancePercentBp: bpOf(e.target.value) })} />}
        <Select label="Round the advance" value={c.rounding} onChange={(e) => set({ rounding: e.target.value })}>
          <option value="NONE">Don&apos;t round</option><option value="UP_TO_RUPEE">Up to the next ₹1</option><option value="UP_TO_TEN">Up to the next ₹10</option><option value="UP_TO_HUNDRED">Up to the next ₹100</option>
        </Select>
        <div className="flex items-end pb-2"><Switch checked={c.applyCodFee} onCheckedChange={(v) => set({ applyCodFee: v })} label="Also charge the COD fee" /></div>
        <Select label="Advance when the order is cancelled" value={c.refundAdvanceOnCancel} onChange={(e) => set({ refundAdvanceOnCancel: e.target.value })}><option value="REFUND">Refund it</option><option value="FORFEIT">Keep it</option></Select>
        <Select label="Advance when the parcel is returned (RTO)" value={c.refundAdvanceOnRto} onChange={(e) => set({ refundAdvanceOnRto: e.target.value })}><option value="FORFEIT">Keep it</option><option value="REFUND">Refund it</option></Select>
      </div>
      <p className="text-xs text-zinc-500">The courier collects only the remaining balance in cash.</p>
    </section>
  );
}

function OnlineFields({ c, set }: { c: OnlineConfig; set: (p: Record<string, unknown>) => void }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-secondary">Prepaid discount</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Discount for paying online" value={c.prepaidDiscountType} onChange={(e) => set({ prepaidDiscountType: e.target.value })}><option value="NONE">None</option><option value="PERCENT">Percent</option><option value="FLAT">Flat amount</option></Select>
        {c.prepaidDiscountType === "PERCENT" && <>
          <Input label="Discount (%)" inputMode="decimal" value={pct(c.prepaidDiscountPercentBp)} onChange={(e) => set({ prepaidDiscountPercentBp: bpOf(e.target.value) })} />
          <Input label="Maximum discount (₹)" inputMode="decimal" value={rupees(c.prepaidDiscountMaxPaise)} onChange={(e) => set({ prepaidDiscountMaxPaise: toPaise(e.target.value) })} placeholder="No cap" />
        </>}
        {c.prepaidDiscountType === "FLAT" && <Input label="Discount (₹)" inputMode="decimal" value={rupees(c.prepaidDiscountFlatPaise)} onChange={(e) => set({ prepaidDiscountFlatPaise: toPaise(e.target.value) ?? 0 })} />}
      </div>
      <p className="text-xs text-zinc-500">Shown at checkout as &quot;You save ₹X by paying online&quot;.</p>
    </section>
  );
}
