"use client";

import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/FormField";
import { CONDITION_FIELDS, CONDITION_OPERATORS, STEP_LABELS, VARIABLES, type StepType } from "@/lib/api/automation";
import type { Segment } from "@/lib/api/segments";
import type { WhatsAppTemplate } from "@/lib/api/whatsapp";

/** UI model: condition branches point at step keys (not positions) so reordering never breaks them. */
export interface UiStep { key: string; stepType: StepType; config: Record<string, unknown> }
interface Props {
  step: UiStep; index: number; total: number; all: UiStep[]; templates: WhatsAppTemplate[]; segments: Segment[];
  onChange: (config: Record<string, unknown>) => void; onMove: (dir: -1 | 1) => void; onRemove: () => void;
}

export function StepCard({ step, index, total, all, templates, segments, onChange, onMove, onRemove }: Props) {
  const c = step.config;
  const set = (patch: Record<string, unknown>) => onChange({ ...c, ...patch });
  const tpl = templates.find((t) => t.name === c.templateId);
  const params = (c.params ?? {}) as Record<string, string>;
  const setParam = (n: number, v: string) => set({ params: { ...params, [String(n)]: v } });
  const others = all.map((s, i) => ({ key: s.key, label: `Step ${i + 1}: ${STEP_LABELS[s.stepType]}` })).filter((_, i) => i !== index);

  return (
    <li className="card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="font-semibold text-secondary"><span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-xs text-primary">{index + 1}</span>{STEP_LABELS[step.stepType]}</p>
        <div className="flex gap-1">
          <Button variant="outline" size="sm" aria-label="Move up" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp className="h-4 w-4" /></Button>
          <Button variant="outline" size="sm" aria-label="Move down" disabled={index === total - 1} onClick={() => onMove(1)}><ArrowDown className="h-4 w-4" /></Button>
          <Button variant="outline" size="sm" aria-label="Remove step" onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>

      {step.stepType === "WAIT" && (
        <div className="flex items-end gap-2">
          <div className="w-28"><Input label="Amount" type="number" min={1} value={String(c.amount ?? 1)} onChange={(e) => set({ amount: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} /></div>
          <div className="w-36"><Select label="Unit" value={String(c.unit ?? "hours")} onChange={(e) => set({ unit: e.target.value })}><option value="minutes">Minutes</option><option value="hours">Hours</option><option value="days">Days</option></Select></div>
        </div>
      )}

      {step.stepType === "SEND_WHATSAPP" && (
        <div className="space-y-3">
          <div className="max-w-sm"><Select label="Template" value={String(c.templateId ?? "")} onChange={(e) => set({ templateId: e.target.value, params: {} })}><option value="">Select a template…</option>{templates.filter((t) => t.isActive).map((t) => <option key={t.id} value={t.name}>{t.name} ({t.category.toLowerCase()})</option>)}</Select></div>
          {tpl && <p className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600">{tpl.bodyText}</p>}
          {tpl && tpl.paramCount > 0 && (
            <table className="w-full text-sm"><thead><tr className="text-left text-xs text-zinc-500"><th className="w-20 pb-1">Param</th><th className="pb-1">Value</th><th className="w-52 pb-1">Insert variable</th></tr></thead>
              <tbody>{Array.from({ length: tpl.paramCount }, (_, i) => i + 1).map((n) => (
                <tr key={n}>
                  <td className="py-1 font-mono">{`{{${n}}}`}</td>
                  <td className="py-1 pr-2"><Input aria-label={`Parameter ${n}`} value={params[String(n)] ?? ""} onChange={(e) => setParam(n, e.target.value)} placeholder="e.g. {{customer.firstName}}" /></td>
                  <td className="py-1"><Select aria-label={`Variable for parameter ${n}`} value="" onChange={(e) => e.target.value && setParam(n, `${params[String(n)] ?? ""}${e.target.value}`)}><option value="">Variable…</option>{VARIABLES.map((v) => <option key={v} value={v}>{v}</option>)}</Select></td>
                </tr>
              ))}</tbody></table>
          )}
          <p className="text-xs text-zinc-500">Only customers with an active WhatsApp opt-in receive this message; everyone else is skipped and logged.</p>
        </div>
      )}

      {(step.stepType === "ADD_TO_SEGMENT" || step.stepType === "REMOVE_FROM_SEGMENT") && (
        <div className="max-w-sm"><Select label="Segment" value={String(c.segmentId ?? "")} onChange={(e) => set({ segmentId: e.target.value })}><option value="">Select a segment…</option>{segments.map((s) => <option key={s.id} value={s.id}>{s.name}{s.isAutoManaged ? " · Auto-managed" : ""}</option>)}</Select></div>
      )}

      {step.stepType === "CONDITION" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-56"><Select label="Field" value={String(c.field ?? "")} onChange={(e) => set({ field: e.target.value })}><option value="">Select…</option>{CONDITION_FIELDS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}</Select></div>
            <div className="w-28"><Select label="Operator" value={String(c.operator ?? "gt")} onChange={(e) => set({ operator: e.target.value })}>{CONDITION_OPERATORS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></div>
            <div className="w-32"><Input label="Value" value={String(c.value ?? "")} onChange={(e) => set({ value: e.target.value === "" ? "" : Number.isNaN(Number(e.target.value)) ? e.target.value : Number(e.target.value) })} /></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="w-64"><Select label="If true, go to" value={String(c.trueKey ?? "")} onChange={(e) => set({ trueKey: e.target.value })}><option value="">Next step</option>{others.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</Select></div>
            <div className="w-64"><Select label="If false, go to" value={String(c.falseKey ?? "")} onChange={(e) => set({ falseKey: e.target.value })}><option value="">Next step</option>{others.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</Select></div>
          </div>
        </div>
      )}

      {step.stepType === "END" && <p className="text-sm text-zinc-500">The workflow finishes here. The goal event (if any) is checked and recorded.</p>}
    </li>
  );
}
