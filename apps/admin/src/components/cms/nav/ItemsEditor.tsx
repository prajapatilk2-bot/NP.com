"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ListTree, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { LinkPicker } from "@/components/cms/LinkPicker";
import { type LinkTarget } from "@nutropact/blocks";
import { BADGE_CLASS, BADGE_COLORS, blankItem, type Item } from "@/lib/nav";
import { IconPicker, TextField, Toggle, UrlInput } from "./fields";

export interface EditorOpts { icons?: boolean; badges?: boolean; children?: boolean; hrefRequired?: boolean; noun?: string; max?: number; useLinkPicker?: boolean }

function Row({ item, index, count, bad, opts, depth, onChange, onMove, onRemove }: { item: Item; index: number; count: number; bad: Set<string>; opts: EditorOpts; depth: number; onChange: (n: Item) => void; onMove: (d: -1 | 1) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(item.children.length > 0 && !item.label);
  const set = (p: Partial<Item>) => onChange({ ...item, ...p });
  const invalid = bad.has(item.key);
  const canNest = opts.children && depth < 2;
  return (
    <li className={`rounded-lg border bg-white p-3 ${invalid ? "border-red-300" : "border-zinc-200"} ${item.enabled ? "" : "opacity-70"}`}>
      <div className="flex items-start gap-2">
        <div className="flex flex-col">
          <button type="button" aria-label="Move up" disabled={index === 0} onClick={() => onMove(-1)} className="rounded p-0.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
          <button type="button" aria-label="Move down" disabled={index === count - 1} onClick={() => onMove(1)} className="rounded p-0.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
        </div>
        <div className="grid min-w-0 flex-1 gap-2">
          <div className="flex flex-wrap items-start gap-2">
            <TextField label="Label" value={item.label} onChange={(v) => set({ label: v })} invalid={invalid && !item.label.trim()} className="min-w-[8rem]" />
            {opts.useLinkPicker ? (
              <LinkPicker value={typeof item.href === "string" ? { type: "url", url: item.href, newTab: false } : (item.href as LinkTarget | null)} onChange={(v) => set({ href: (v as { url: string }).url || "" })} disabled={invalid} />
            ) : (
              <UrlInput value={item.href} onChange={(v) => set({ href: v })} invalid={invalid && !!opts.hrefRequired && !item.href.trim()} />
            )}
          </div>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
            {opts.icons && <IconPicker value={item.icon} onChange={(v) => set({ icon: v })} />}
            {opts.badges && (
              <>
                <TextField label="Badge (New, Hot, Sale…)" value={item.badge} onChange={(v) => set({ badge: v })} className="max-w-[10rem] flex-none" />
                {item.badge.trim() && (
                  <div className="text-xs text-zinc-500">Badge colour
                    <div className="mt-1 flex items-center gap-1.5">
                      {BADGE_COLORS.map((c) => <button key={c} type="button" aria-label={c} aria-pressed={item.badgeColor === c} onClick={() => set({ badgeColor: c })} className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${BADGE_CLASS[c]} ${item.badgeColor === c ? "ring-2 ring-secondary" : ""}`}>{c}</button>)}
                    </div>
                  </div>
                )}
              </>
            )}
            <Toggle label="Enabled" checked={item.enabled} onChange={(v) => set({ enabled: v })} />
            {opts.badges && <Toggle label="Open in new tab" checked={item.newTab} onChange={(v) => set({ newTab: v })} />}
          </div>
          {canNest && (
            <div>
              <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-1 text-xs font-medium text-primary">
                {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />} Sub-items ({item.children.length})
              </button>
              {open && (
                <div className="mt-2 border-l-2 border-zinc-200 pl-3">
                  <ItemsEditor items={item.children} onChange={(c) => set({ children: c })} bad={bad} depth={depth + 1} opts={{ ...opts, icons: false, hrefRequired: true, noun: "sub-item" }} />
                </div>
              )}
            </div>
          )}
        </div>
        <button type="button" aria-label="Delete item" onClick={onRemove} className="rounded p-1.5 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
      </div>
    </li>
  );
}

export function ItemsEditor({ items, onChange, bad, opts, depth = 0 }: { items: Item[]; onChange: (i: Item[]) => void; bad: Set<string>; opts: EditorOpts; depth?: number }) {
  const noun = opts.noun ?? "item";
  const move = (i: number, d: -1 | 1) => { const n = [...items]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j]!, n[i]!]; onChange(n); };
  const full = opts.max !== undefined && items.length >= opts.max;
  return (
    <div className="space-y-2">
      {items.length === 0 ? (
        <div className="flex flex-col items-center rounded-lg border border-dashed border-zinc-300 px-4 py-6 text-center text-sm text-zinc-500">
          <ListTree className="mb-2 h-7 w-7 text-zinc-400" aria-hidden />
          No {noun}s yet. Click + Add {noun}
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((it, i) => <Row key={it.key} item={it} index={i} count={items.length} bad={bad} opts={opts} depth={depth} onChange={(n) => onChange(items.map((x, j) => (j === i ? n : x)))} onMove={(d) => move(i, d)} onRemove={() => onChange(items.filter((_, j) => j !== i))} />)}
        </ul>
      )}
      <Button type="button" variant="outline" size="sm" disabled={full} onClick={() => onChange([...items, blankItem()])}><Plus className="mr-1 h-4 w-4" /> Add {noun}</Button>
    </div>
  );
}
