"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/FormField";
import { cn } from "@/lib/cn";
import { CONDITION_LABELS, isGroup, newCondition, OP_LABELS, type CompareOp, type Condition, type Group } from "@/lib/api/segments";

export interface Option { id: string; name: string }
interface Lookups { products: Option[]; categories: Option[] }

const W = ({ w, children }: { w: string; children: React.ReactNode }) => <div className={w}>{children}</div>;

function ConditionRow({ c, onChange, onRemove, lookups }: { c: Condition; onChange: (c: Condition) => void; onRemove: () => void; lookups: Lookups }) {
  const numeric = c.type === "total_orders" || c.type === "lifetime_value" || c.type === "days_since_last_order";
  const productPicker = (value: string, set: (id: string) => void) => (
    <W w="min-w-[14rem] flex-1"><Select aria-label="Product" value={value} onChange={(e) => set(e.target.value)}><option value="">Choose a product…</option>{lookups.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></W>
  );
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-white p-2">
      <W w="w-64"><Select aria-label="Condition type" value={c.type} onChange={(e) => onChange(newCondition(e.target.value as Condition["type"]))}>
        {(Object.keys(CONDITION_LABELS) as Condition["type"][]).map((t) => <option key={t} value={t}>{CONDITION_LABELS[t]}</option>)}
      </Select></W>
      {numeric && "operator" in c && (
        <>
          <W w="w-40"><Select aria-label="Operator" value={c.operator} onChange={(e) => onChange({ ...c, operator: e.target.value as CompareOp })}>{(Object.keys(OP_LABELS) as CompareOp[]).map((o) => <option key={o} value={o}>{OP_LABELS[o]}</option>)}</Select></W>
          <W w="w-28"><Input aria-label="Value" type="number" min={0} value={Number.isFinite(c.value) ? c.value : ""} onChange={(e) => onChange({ ...c, value: e.target.value === "" ? NaN : Number(e.target.value) })} /></W>
        </>
      )}
      {c.type === "product_viewed" && (<>{productPicker(c.productId, (productId) => onChange({ ...c, productId }))}
        <W w="w-48"><Input aria-label="Within days (optional)" type="number" min={1} placeholder="Within days (optional)" value={c.withinDays ?? ""} onChange={(e) => onChange({ ...c, withinDays: e.target.value === "" ? undefined : Number(e.target.value) })} /></W></>)}
      {c.type === "product_purchased" && productPicker(c.productId, (productId) => onChange({ ...c, productId }))}
      {c.type === "category_purchased" && (
        <W w="min-w-[14rem] flex-1"><Select aria-label="Category" value={c.categoryId} onChange={(e) => onChange({ ...c, categoryId: e.target.value })}><option value="">Choose a category…</option>{lookups.categories.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</Select></W>
      )}
      {(c.type === "marketing_consent" || c.type === "whatsapp_consent") && (
        <W w="w-44"><Select aria-label="Consent value" value={String(c.value)} onChange={(e) => onChange({ ...c, value: e.target.value === "true" })}><option value="true">Opted in</option><option value="false">Not opted in</option></Select></W>
      )}
      <Button variant="ghost" size="icon" aria-label="Remove condition" onClick={onRemove} className="ml-auto text-error"><Trash2 className="h-4 w-4" aria-hidden /></Button>
    </div>
  );
}

function GroupEditor({ g, onChange, onRemove, lookups, depth }: { g: Group; onChange: (g: Group) => void; onRemove?: () => void; lookups: Lookups; depth: number }) {
  const set = (i: number, n: Condition | Group) => onChange({ ...g, conditions: g.conditions.map((x, j) => (j === i ? n : x)) });
  const del = (i: number) => onChange({ ...g, conditions: g.conditions.filter((_, j) => j !== i) });
  return (
    <div className={cn("space-y-2 rounded-xl p-3", depth === 0 ? "border border-zinc-200 bg-zinc-50" : "border border-dashed border-primary/40 bg-primary/5")}>
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold uppercase text-zinc-500">{depth === 0 ? "Match" : "Group:"}</span>
        <div role="group" aria-label="Combine conditions with" className="inline-flex overflow-hidden rounded-lg border border-zinc-300">
          {(["AND", "OR"] as const).map((op) => <button key={op} type="button" aria-pressed={g.operator === op} onClick={() => onChange({ ...g, operator: op })} className={cn("px-3 py-1 text-xs font-bold", g.operator === op ? "bg-primary text-white" : "bg-white text-zinc-600 hover:bg-zinc-100")}>{op === "AND" ? "ALL (AND)" : "ANY (OR)"}</button>)}
        </div>
        {onRemove && <Button variant="ghost" size="sm" onClick={onRemove} className="ml-auto text-error"><Trash2 className="h-4 w-4" aria-hidden /> Remove group</Button>}
      </div>
      {g.conditions.length === 0 && <p className="py-2 text-sm text-zinc-500">No conditions yet.</p>}
      {g.conditions.map((n, i) => isGroup(n)
        ? <GroupEditor key={i} g={n} onChange={(x) => set(i, x)} onRemove={() => del(i)} lookups={lookups} depth={depth + 1} />
        : <ConditionRow key={i} c={n} onChange={(x) => set(i, x)} onRemove={() => del(i)} lookups={lookups} />)}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => onChange({ ...g, conditions: [...g.conditions, newCondition("total_orders")] })}><Plus className="h-4 w-4" aria-hidden /> Add condition</Button>
        {depth === 0 && <Button variant="outline" size="sm" onClick={() => onChange({ ...g, conditions: [...g.conditions, { operator: "OR", conditions: [newCondition("total_orders")] }] })}><Plus className="h-4 w-4" aria-hidden /> Add group</Button>}
      </div>
    </div>
  );
}

export function RuleBuilder({ value, onChange, lookups }: { value: Group; onChange: (g: Group) => void; lookups: Lookups }) {
  return <GroupEditor g={value} onChange={onChange} lookups={lookups} depth={0} />;
}
