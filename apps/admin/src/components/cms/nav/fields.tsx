"use client";

import { Switch } from "@/components/ui/Switch";
import { COLOR_SWATCHES, ICONS, isHex } from "@/lib/nav";

/** Single-line URL input with a "/" hint. */
export function UrlInput({ value, onChange, placeholder = "/shop or https://…", invalid, label = "URL" }: { value: string; onChange: (v: string) => void; placeholder?: string; invalid?: boolean; label?: string }) {
  return (
    <label className="block min-w-0 flex-1 text-xs text-zinc-500">{label}
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-invalid={invalid || undefined} className={`mt-1 w-full rounded-md border px-2 py-1.5 font-mono text-xs text-secondary ${invalid ? "border-red-400" : "border-zinc-300"}`} />
      <span className="mt-0.5 block text-[10px] text-zinc-400">Internal links start with “/”, e.g. /products</span>
    </label>
  );
}

export function TextField({ label, value, onChange, placeholder, invalid, type = "text", className = "" }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; invalid?: boolean; type?: string; className?: string }) {
  return (
    <label className={`block min-w-0 flex-1 text-xs text-zinc-500 ${className}`}>{label}
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-invalid={invalid || undefined} className={`mt-1 w-full rounded-md border px-2 py-1.5 text-sm text-secondary ${invalid ? "border-red-400" : "border-zinc-300"}`} />
    </label>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <div className="flex items-center gap-2 text-xs text-zinc-600"><Switch checked={checked} onCheckedChange={onChange} label={label} /><span>{label}</span></div>;
}

export function IconPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-xs text-zinc-500">Icon
      <select value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 block rounded-md border border-zinc-300 px-2 py-1.5 text-sm text-secondary">
        <option value="">None</option>
        {ICONS.map((i) => <option key={i.emoji} value={i.emoji}>{i.emoji} {i.label}</option>)}
        {value && !ICONS.some((i) => i.emoji === value) && <option value={value}>{value}</option>}
      </select>
    </label>
  );
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const ok = isHex(value);
  return (
    <div className="text-xs text-zinc-500">{label}
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <input type="color" aria-label={`${label} picker`} value={ok && value.length === 7 ? value : "#000000"} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-8 w-8 cursor-pointer rounded border border-zinc-300 p-0" />
        <input value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!ok} className={`w-24 rounded-md border px-2 py-1.5 font-mono text-xs ${ok ? "border-zinc-300" : "border-red-400"}`} />
        {COLOR_SWATCHES.map((c) => <button key={c} type="button" aria-label={`Use ${c}`} onClick={() => onChange(c)} style={{ background: c }} className="h-5 w-5 rounded-full border border-zinc-300" />)}
      </div>
    </div>
  );
}
