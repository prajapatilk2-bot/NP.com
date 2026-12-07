"use client";

import { Plus, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/FormField";
import { Switch } from "@/components/ui/Switch";
import { unwrap } from "@/lib/api/client";
import { listProducts } from "@/lib/api/products";
import type { AutoCondition, AutoDiscount, Bogo, Bundle, DiscountType, FlashSale, StackingMode } from "@/lib/api/promotions";
import { formatINR, fromLocalInput, toLocalInput } from "@/lib/format";
import { FormCard, PromoFormPage, type FrameApi } from "./PromoFormFrame";
import { CategoryPicker, ProductPicker } from "./shared";

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
const check = (f: FrameApi, ok: boolean, msg: string) => { if (!ok) f.fail(msg); return ok; };

/** Shared by every form: schedule + enabled. */
function Schedule({ start, end, onStart, onEnd, active, onActive, required }: { start: string; end: string; onStart: (v: string) => void; onEnd: (v: string) => void; active: boolean; onActive: (v: boolean) => void; required?: boolean }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label={required ? "Starts at *" : "Starts at"} type="datetime-local" value={start} onChange={(e) => onStart(e.target.value)} hint={required ? undefined : "Leave empty to start immediately"} />
        <Input label={required ? "Ends at *" : "Ends at"} type="datetime-local" value={end} onChange={(e) => onEnd(e.target.value)} hint={required ? undefined : "Leave empty to run until switched off"} />
      </div>
      <Switch label="Enabled" checked={active} onCheckedChange={onActive} />
    </>
  );
}
function Discount({ type, value, onType, onValue, label = "Discount" }: { type: DiscountType; value: string; onType: (t: DiscountType) => void; onValue: (v: string) => void; label?: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Select label={`${label} type`} value={type} onChange={(e) => onType(e.target.value as DiscountType)}><option value="PERCENTAGE">Percentage (%)</option><option value="FIXED_AMOUNT">Fixed amount (₹ off)</option></Select>
      <Input label={`${label} value ${type === "PERCENTAGE" ? "(%)" : "(₹)"}`} inputMode="decimal" value={value} onChange={(e) => onValue(e.target.value)} />
    </div>
  );
}
const validDiscount = (f: FrameApi, type: DiscountType, v: number) => check(f, Number.isFinite(v) && v > 0, "Enter a discount value above 0") && check(f, type !== "PERCENTAGE" || v <= 100, "A percentage can't exceed 100");
const validWindow = (f: FrameApi, s: string, e: string) => check(f, !s || !e || new Date(e) > new Date(s), "The end must be after the start");

// ── Flash sale ──────────────────────────────────────────────────────────────
export function FlashSaleForm({ id }: { id?: string }) {
  return <PromoFormPage<FlashSale> kind="flash-sales" id={id} singular="Flash sale">{(c, api) => <FlashInner c={c} api={api} />}</PromoFormPage>;
}
function FlashInner({ c, api }: { c: FlashSale | null; api: FrameApi }) {
  const [name, setName] = useState(c?.name ?? "");
  const [type, setType] = useState<DiscountType>(c?.discountType ?? "PERCENTAGE");
  const [value, setValue] = useState(c ? String(Number(c.discountValue)) : "");
  const [start, setStart] = useState(toLocalInput(c?.startsAt)); const [end, setEnd] = useState(toLocalInput(c?.endsAt));
  const [active, setActive] = useState(c?.isActive ?? true);
  const [products, setProducts] = useState(c?.productIds ?? []); const [cats, setCats] = useState(c?.categoryIds ?? []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!check(api, !!name.trim(), "Name is required") || !validDiscount(api, type, num(value)) || !check(api, !!start && !!end, "Start and end are required") || !validWindow(api, start, end)) return;
    void api.submit({ name: name.trim(), discountType: type, discountValue: num(value), startsAt: fromLocalInput(start), endsAt: fromLocalInput(end), isActive: active, productIds: products, categoryIds: cats });
  };
  return (
    <FormCard onSubmit={submit} api={api} submitLabel="Save flash sale">
      <Input label="Name *" value={name} onChange={(e) => setName(e.target.value)} />
      <Discount type={type} value={value} onType={setType} onValue={setValue} />
      <Schedule required start={start} end={end} onStart={setStart} onEnd={setEnd} active={active} onActive={setActive} />
      <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-3">
        <legend className="px-1 text-sm font-semibold text-secondary">Applies to</legend>
        <p className="text-xs text-zinc-500">Pick products and/or categories. Leave both empty to put the whole catalogue on sale.</p>
        <ProductPicker value={products} onChange={setProducts} />
        <CategoryPicker value={cats} onChange={setCats} />
        {!products.length && !cats.length && <p className="rounded bg-warning/15 px-3 py-2 text-xs font-medium text-amber-700">No products or categories selected — this sale will apply to the whole catalogue.</p>}
      </fieldset>
    </FormCard>
  );
}

// ── BOGO ────────────────────────────────────────────────────────────────────
export function BogoForm({ id }: { id?: string }) {
  return <PromoFormPage<Bogo> kind="bogo" id={id} singular="BOGO offer">{(c, api) => <BogoInner c={c} api={api} />}</PromoFormPage>;
}
function BogoInner({ c, api }: { c: Bogo | null; api: FrameApi }) {
  const [name, setName] = useState(c?.name ?? "");
  const [buy, setBuy] = useState(c?.buyProductIds ?? []); const [get, setGet] = useState(c?.getProductIds ?? []);
  const [buyQty, setBuyQty] = useState(String(c?.buyQuantity ?? 1)); const [getQty, setGetQty] = useState(String(c?.getQuantity ?? 1));
  const [type, setType] = useState<DiscountType>(c?.getDiscountType ?? "PERCENTAGE"); const [value, setValue] = useState(c ? String(Number(c.getDiscountValue)) : "100");
  const [max, setMax] = useState(c?.maxUsesPerOrder?.toString() ?? "");
  const [start, setStart] = useState(toLocalInput(c?.startsAt)); const [end, setEnd] = useState(toLocalInput(c?.endsAt)); const [active, setActive] = useState(c?.isActive ?? true);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const bq = num(buyQty), gq = num(getQty), mx = num(max);
    if (!check(api, !!name.trim(), "Name is required") || !check(api, buy.length > 0, "Choose at least one \"buy\" product")
      || !check(api, Number.isInteger(bq) && bq >= 1, "Buy quantity must be a whole number ≥ 1") || !check(api, Number.isInteger(gq) && gq >= 1, "Get quantity must be a whole number ≥ 1")
      || !validDiscount(api, type, num(value)) || !check(api, max === "" || (Number.isInteger(mx) && mx >= 1), "Max uses per order must be a whole number ≥ 1") || !validWindow(api, start, end)) return;
    void api.submit({ name: name.trim(), buyProductIds: buy, buyQuantity: bq, getProductIds: get, getQuantity: gq, getDiscountType: type, getDiscountValue: num(value), maxUsesPerOrder: max === "" ? (c ? null : undefined) : mx, startsAt: c ? (fromLocalInput(start) ?? null) : fromLocalInput(start), endsAt: c ? (fromLocalInput(end) ?? null) : fromLocalInput(end), isActive: active });
  };
  return (
    <FormCard onSubmit={submit} api={api} submitLabel="Save BOGO offer">
      <Input label="Name *" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-3"><legend className="px-1 text-sm font-semibold text-secondary">Buy</legend>
          <ProductPicker label="Buy products *" value={buy} onChange={setBuy} />
          <Input label="Buy quantity" inputMode="numeric" value={buyQty} onChange={(e) => setBuyQty(e.target.value)} />
        </fieldset>
        <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-3"><legend className="px-1 text-sm font-semibold text-secondary">Get</legend>
          <ProductPicker label="Get products" value={get} onChange={setGet} />
          <p className="-mt-1 text-xs text-zinc-500">Leave empty to discount the cheapest unit of the buy products.</p>
          <Input label="Get quantity" inputMode="numeric" value={getQty} onChange={(e) => setGetQty(e.target.value)} />
        </fieldset>
      </div>
      <Discount label="Reward" type={type} value={value} onType={setType} onValue={setValue} />
      <p className="-mt-2 text-xs text-zinc-500">100% off = free. Customers must already have the reward items in the cart.</p>
      <Input label="Max uses per order" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} hint="Optional — leave empty for no limit" />
      <Schedule start={start} end={end} onStart={setStart} onEnd={setEnd} active={active} onActive={setActive} />
    </FormCard>
  );
}

// ── Bundle ──────────────────────────────────────────────────────────────────
interface Row { variantId: string; quantity: number; label: string; unitPrice: number }
export function BundleForm({ id }: { id?: string }) {
  return <PromoFormPage<Bundle> kind="bundles" id={id} singular="Bundle">{(c, api) => <BundleInner c={c} api={api} />}</PromoFormPage>;
}
function BundleInner({ c, api }: { c: Bundle | null; api: FrameApi }) {
  const [name, setName] = useState(c?.name ?? ""); const [slug, setSlug] = useState(c?.slug ?? ""); const [desc, setDesc] = useState(c?.description ?? "");
  const [price, setPrice] = useState(c ? String(c.bundlePrice) : "");
  const [rows, setRows] = useState<Row[]>((c?.items ?? []).map((i) => ({ variantId: i.variantId, quantity: i.quantity, label: `${i.productName} — ${i.variantName}`, unitPrice: i.unitPrice })));
  const [start, setStart] = useState(toLocalInput(c?.startsAt)); const [end, setEnd] = useState(toLocalInput(c?.endsAt)); const [active, setActive] = useState(c?.isActive ?? true);
  const [q, setQ] = useState(""); const [found, setFound] = useState<Row[]>([]); const [busy, setBusy] = useState(false);

  const mrp = useMemo(() => rows.reduce((s, r) => s + r.unitPrice * r.quantity, 0), [rows]);
  const p = num(price);
  const savings = Number.isFinite(p) ? Math.max(0, mrp - p) : 0;
  const pct = mrp > 0 ? Math.round((savings / mrp) * 100) : 0;

  const search = async () => {
    setBusy(true);
    const r = await unwrap(listProducts({ search: q || undefined, limit: 8 })).catch(() => null);
    setBusy(false);
    setFound((r?.data ?? []).flatMap((pr) => pr.variants.filter((v) => v.isActive).map((v) => ({ variantId: v.id, quantity: 1, label: `${pr.name} — ${v.name}`, unitPrice: Number(v.price) }))));
  };
  const add = (r: Row) => setRows((cur) => (cur.some((x) => x.variantId === r.variantId) ? cur.map((x) => (x.variantId === r.variantId ? { ...x, quantity: x.quantity + 1 } : x)) : [...cur, r]));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!check(api, !!name.trim(), "Name is required") || !check(api, rows.length > 0, "Add at least one item") || !check(api, rows.every((r) => Number.isInteger(r.quantity) && r.quantity >= 1), "Item quantities must be whole numbers ≥ 1")
      || !check(api, Number.isFinite(p) && p > 0, "Enter the bundle price") || !check(api, p <= mrp, "The bundle price is higher than buying the items separately") || !validWindow(api, start, end)) return;
    void api.submit({ name: name.trim(), ...(slug.trim() ? { slug: slug.trim() } : {}), description: desc.trim() || (c ? null : undefined), bundlePrice: p, isActive: active, items: rows.map((r) => ({ variantId: r.variantId, quantity: r.quantity })), startsAt: c ? (fromLocalInput(start) ?? null) : fromLocalInput(start), endsAt: c ? (fromLocalInput(end) ?? null) : fromLocalInput(end) });
  };
  return (
    <FormCard onSubmit={submit} api={api} submitLabel="Save bundle">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Name *" value={name} onChange={(e) => setName(e.target.value)} />
        <Input label="URL slug" value={slug} onChange={(e) => setSlug(e.target.value)} hint="Optional — generated from the name. Page: /bundles/<slug>" />
      </div>
      <Textarea label="Description" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} />
      <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-3">
        <legend className="px-1 text-sm font-semibold text-secondary">Items</legend>
        <div className="flex gap-2"><Input aria-label="Search products" placeholder="Search products to add…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void search(); } }} /><Button type="button" variant="outline" loading={busy} onClick={() => void search()}>Search</Button></div>
        {found.length > 0 && <ul className="max-h-48 divide-y overflow-auto rounded-lg border">{found.map((r) => <li key={r.variantId}><button type="button" onClick={() => add(r)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-zinc-50"><span>{r.label}</span><span className="flex items-center gap-2 text-zinc-500">{formatINR(r.unitPrice)} <Plus className="h-4 w-4 text-primary" /></span></button></li>)}</ul>}
        {rows.length === 0 ? <p className="text-sm text-zinc-500">No items yet — search above and click a variant to add it.</p> : (
          <table className="w-full text-sm"><thead><tr className="text-left text-xs text-zinc-500"><th className="py-1">Item</th><th>MRP</th><th className="w-24">Qty</th><th>Line MRP</th><th /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.variantId} className="border-t"><td className="py-2 pr-2">{r.label}</td><td>{formatINR(r.unitPrice)}</td>
                <td><input aria-label={`Quantity of ${r.label}`} className="h-8 w-20 rounded border border-zinc-300 px-2" inputMode="numeric" value={r.quantity} onChange={(e) => setRows((cur) => cur.map((x) => (x.variantId === r.variantId ? { ...x, quantity: Number(e.target.value) || 0 } : x)))} /></td>
                <td>{formatINR(r.unitPrice * r.quantity)}</td>
                <td className="text-right"><Button type="button" variant="ghost" size="icon" aria-label={`Remove ${r.label}`} onClick={() => setRows((cur) => cur.filter((x) => x.variantId !== r.variantId))}><Trash2 className="h-4 w-4 text-error" /></Button></td></tr>
            ))}</tbody></table>
        )}
      </fieldset>
      <div className="grid items-end gap-3 sm:grid-cols-3">
        <Input label="Bundle price (₹) *" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        <div className="text-sm"><span className="block text-zinc-500">Items bought separately</span><span className="font-semibold">{formatINR(mrp)}</span></div>
        <div className="text-sm"><span className="block text-zinc-500">Customer saves</span><span className="font-semibold text-green-700">{formatINR(savings)} ({pct}%)</span></div>
      </div>
      <Schedule start={start} end={end} onStart={setStart} onEnd={setEnd} active={active} onActive={setActive} />
    </FormCard>
  );
}

// ── Auto-discount ───────────────────────────────────────────────────────────
const COND_LABEL: Record<AutoCondition["type"], string> = { MIN_CART_VALUE: "Cart value is at least (₹)", MIN_ITEM_COUNT: "Cart has at least N items", PRODUCT_IN_CART: "Cart contains product", CATEGORY_IN_CART: "Cart contains category", FIRST_ORDER: "Customer's first order", CUSTOMER_TAG: "Customer segment / tag" };
const blank = (t: AutoCondition["type"]): AutoCondition => t === "MIN_CART_VALUE" || t === "MIN_ITEM_COUNT" ? { type: t, value: 0 } : t === "PRODUCT_IN_CART" ? { type: t, productIds: [] } : t === "CATEGORY_IN_CART" ? { type: t, categoryIds: [] } : t === "CUSTOMER_TAG" ? { type: t, tags: [] } : { type: "FIRST_ORDER" };

export function AutoDiscountForm({ id }: { id?: string }) {
  return <PromoFormPage<AutoDiscount> kind="auto-discounts" id={id} singular="Auto-discount">{(c, api) => <AutoInner c={c} api={api} />}</PromoFormPage>;
}
function AutoInner({ c, api }: { c: AutoDiscount | null; api: FrameApi }) {
  const [name, setName] = useState(c?.name ?? "");
  const [priority, setPriority] = useState(String(c?.priority ?? 0)); const [mode, setMode] = useState<StackingMode>(c?.stackingMode ?? "EXCLUSIVE");
  const [conds, setConds] = useState<AutoCondition[]>(c?.conditions ?? []);
  const [type, setType] = useState<DiscountType>(c?.discountType ?? "PERCENTAGE"); const [value, setValue] = useState(c ? String(Number(c.discountValue)) : "");
  const [cap, setCap] = useState(c?.maximumDiscount != null ? String(Number(c.maximumDiscount)) : "");
  const [start, setStart] = useState(toLocalInput(c?.startsAt)); const [end, setEnd] = useState(toLocalInput(c?.endsAt)); const [active, setActive] = useState(c?.isActive ?? true);
  const [newType, setNewType] = useState<AutoCondition["type"]>("MIN_CART_VALUE");
  const setCond = (i: number, next: AutoCondition) => setConds((cur) => cur.map((x, k) => (k === i ? next : x)));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const pr = num(priority), cp = num(cap);
    const bad = conds.find((k) => ((k.type === "MIN_CART_VALUE" || k.type === "MIN_ITEM_COUNT") && !(k.value > 0)) || (k.type === "PRODUCT_IN_CART" && !k.productIds.length) || (k.type === "CATEGORY_IN_CART" && !k.categoryIds.length) || (k.type === "CUSTOMER_TAG" && !k.tags.length));
    if (!check(api, !!name.trim(), "Name is required") || !check(api, conds.length > 0, "Add at least one condition") || !check(api, !bad, bad ? `Complete the "${COND_LABEL[bad.type]}" condition` : "")
      || !check(api, !conds.some((k) => k.type === "MIN_ITEM_COUNT" && !Number.isInteger(k.value)), "Item count must be a whole number") || !validDiscount(api, type, num(value))
      || !check(api, Number.isInteger(pr), "Priority must be a whole number") || !check(api, cap === "" || (Number.isFinite(cp) && cp > 0), "Maximum discount must be above 0") || !validWindow(api, start, end)) return;
    void api.submit({ name: name.trim(), priority: pr, stackingMode: mode, conditions: conds, discountType: type, discountValue: num(value), maximumDiscount: cap === "" ? (c ? null : undefined) : cp, startsAt: c ? (fromLocalInput(start) ?? null) : fromLocalInput(start), endsAt: c ? (fromLocalInput(end) ?? null) : fromLocalInput(end), isActive: active });
  };
  return (
    <FormCard onSubmit={submit} api={api} submitLabel="Save auto-discount">
      <Input label="Name *" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Stacking" value={mode} onChange={(e) => setMode(e.target.value as StackingMode)} hint={mode === "EXCLUSIVE" ? "Only the highest-priority exclusive rule applies; cumulative rules are skipped when one matches." : "Stacks with other cumulative rules (not with an exclusive one)."}><option value="EXCLUSIVE">Exclusive</option><option value="CUMULATIVE">Cumulative</option></Select>
        <Input label="Priority" inputMode="numeric" value={priority} onChange={(e) => setPriority(e.target.value)} hint="Higher number wins among exclusive rules" />
      </div>
      <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-3">
        <legend className="px-1 text-sm font-semibold text-secondary">Conditions (all must match)</legend>
        {conds.length === 0 && <p className="text-sm text-zinc-500">No conditions yet.</p>}
        {conds.map((k, i) => (
          <div key={i} className="flex flex-wrap items-start gap-3 rounded-lg bg-zinc-50 p-3">
            <div className="min-w-[12rem] flex-1 space-y-2">
              <p className="text-sm font-semibold text-secondary">{COND_LABEL[k.type]}</p>
              {(k.type === "MIN_CART_VALUE" || k.type === "MIN_ITEM_COUNT") && <Input aria-label={COND_LABEL[k.type]} inputMode="decimal" value={k.value || ""} onChange={(e) => setCond(i, { ...k, value: Number(e.target.value) || 0 })} />}
              {k.type === "PRODUCT_IN_CART" && <ProductPicker label="Products (any of)" value={k.productIds} onChange={(ids) => setCond(i, { ...k, productIds: ids })} />}
              {k.type === "CATEGORY_IN_CART" && <CategoryPicker label="Categories (any of)" value={k.categoryIds} onChange={(ids) => setCond(i, { ...k, categoryIds: ids })} />}
              {k.type === "CUSTOMER_TAG" && <Input label="Tags / segment names (comma separated)" value={k.tags.join(", ")} onChange={(e) => setCond(i, { ...k, tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} hint="Matches the customer's RFM segment or any segment they belong to" />}
              {k.type === "FIRST_ORDER" && <p className="text-xs text-zinc-500">Only for logged-in customers with no previous orders.</p>}
            </div>
            <Button type="button" variant="ghost" size="icon" aria-label="Remove condition" onClick={() => setConds((cur) => cur.filter((_, idx) => idx !== i))}><Trash2 className="h-4 w-4 text-error" /></Button>
          </div>
        ))}
        <div className="flex gap-2"><Select aria-label="Condition type" value={newType} onChange={(e) => setNewType(e.target.value as AutoCondition["type"])}>{(Object.keys(COND_LABEL) as AutoCondition["type"][]).map((t) => <option key={t} value={t}>{COND_LABEL[t]}</option>)}</Select><Button type="button" variant="outline" onClick={() => setConds((cur) => [...cur, blank(newType)])}><Plus className="h-4 w-4" /> Add</Button></div>
      </fieldset>
      <Discount type={type} value={value} onType={setType} onValue={setValue} />
      {type === "PERCENTAGE" && <Input label="Maximum discount (₹)" inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} hint="Optional cap on the percentage discount" />}
      <Schedule start={start} end={end} onStart={setStart} onEnd={setEnd} active={active} onActive={setActive} />
    </FormCard>
  );
}
