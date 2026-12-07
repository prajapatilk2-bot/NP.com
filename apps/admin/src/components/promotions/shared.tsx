"use client";

import { Check, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { listCategories } from "@/lib/api/categories";
import { unwrap } from "@/lib/api/client";
import { listProducts } from "@/lib/api/products";
import type { PromoStatus } from "@/lib/api/promotions";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import type { Category } from "@/types/api";

const STATUS_BADGE: Record<PromoStatus, { status: string; label: string }> = {
  active: { status: "ACTIVE", label: "Active" }, upcoming: { status: "SCHEDULED", label: "Scheduled" }, ended: { status: "ENDED", label: "Ended" }, inactive: { status: "INACTIVE", label: "Inactive" },
};
/** Active green · Scheduled blue · Ended / Inactive grey. */
export function PromoStatusBadge({ status }: { status: PromoStatus }) {
  const b = STATUS_BADGE[status] ?? STATUS_BADGE.inactive;
  return <StatusBadge status={b.status} label={b.label} />;
}

export const dateRange = (s: string | null, e: string | null) => (!s && !e ? "Always" : `${s ? formatDate(s) : "—"} → ${e ? formatDate(e) : "No end"}`);

export interface Option { id: string; label: string; hint?: string }

/** Searchable multi-select. `search` fetches options for the typed text (async); `labels` resolves ids that are already selected. */
export function MultiSelect({ label, value, onChange, search, labels, placeholder = "Search…", error }: {
  label: string; value: string[]; onChange: (ids: string[]) => void; search: (q: string) => Promise<Option[]>; labels: Record<string, string>; placeholder?: string; error?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState<Option[]>([]);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setBusy(true);
    const t = setTimeout(() => { search(q).then((o) => live && setOpts(o)).catch(() => live && setOpts([])).finally(() => live && setBusy(false)); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return (
    <div ref={box} className="relative w-full">
      <span className="mb-1 block text-sm font-medium text-zinc-700">{label}</span>
      <div className={cn("flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border bg-white px-2 py-1.5", error ? "border-error" : "border-zinc-300")} onClick={() => setOpen(true)}>
        {value.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
            {labels[id] ?? id}
            <button type="button" aria-label={`Remove ${labels[id] ?? id}`} onClick={(e) => { e.stopPropagation(); toggle(id); }}><X className="h-3 w-3" /></button>
          </span>
        ))}
        <span className="flex min-w-[8rem] flex-1 items-center gap-1"><Search className="h-3.5 w-3.5 text-zinc-400" /><input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} placeholder={value.length ? "" : placeholder} className="h-6 w-full bg-transparent text-sm outline-none" aria-label={`Search ${label}`} /></span>
      </div>
      {open && (
        <ul role="listbox" aria-multiselectable className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-zinc-200 bg-white py-1 shadow-lg">
          {busy && <li className="px-3 py-2 text-sm text-zinc-500">Searching…</li>}
          {!busy && !opts.length && <li className="px-3 py-2 text-sm text-zinc-500">No matches</li>}
          {opts.map((o) => (
            <li key={o.id} role="option" aria-selected={value.includes(o.id)}>
              <button type="button" onClick={() => toggle(o.id)} className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-zinc-50">
                <span>{o.label}{o.hint && <span className="ml-2 text-xs text-zinc-400">{o.hint}</span>}</span>
                {value.includes(o.id) && <Check className="h-4 w-4 text-primary" />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-error">{error}</p>}
    </div>
  );
}

/** Keeps a id → name map for everything the user has seen or already selected (so chips show names, not ids). */
export function useLabels(selected: string[], resolve: (ids: string[]) => Promise<Record<string, string>>) {
  const [known, setKnown] = useState<Record<string, string>>({});
  const key = selected.filter((id) => !known[id]).join(",");
  useEffect(() => {
    if (!key) return;
    let live = true;
    resolve(key.split(",")).then((m) => live && setKnown((k) => ({ ...k, ...m }))).catch(() => undefined);
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { labels: known, remember: (o: Option[]) => setKnown((k) => ({ ...k, ...Object.fromEntries(o.map((x) => [x.id, x.label])) })) };
}

const flatten = (cats: Category[], depth = 0): Option[] => cats.flatMap((c) => [{ id: c.id, label: c.name, hint: depth ? "sub-category" : undefined }, ...flatten(c.children ?? [], depth + 1)]);

/** Async product picker over /admin/products (search by name). */
export function ProductPicker({ label = "Products", value, onChange, error }: { label?: string; value: string[]; onChange: (ids: string[]) => void; error?: string }) {
  const { labels, remember } = useLabels(value, async (ids) => {
    const out: Record<string, string> = {};
    const { getProduct } = await import("@/lib/api/products");
    await Promise.all(ids.map(async (id) => { const r = await getProduct(id); if (r.data) out[id] = r.data.name; }));
    return out;
  });
  return <MultiSelect label={label} value={value} onChange={onChange} labels={labels} error={error} placeholder="Search products…"
    search={async (q) => { const r = await unwrap(listProducts({ search: q || undefined, limit: 20 })); const o = r.data.map((p) => ({ id: p.id, label: p.name })); remember(o); return o; }} />;
}

/** Category picker (the category tree is small, so it is loaded once and filtered locally). */
export function CategoryPicker({ label = "Categories", value, onChange, error }: { label?: string; value: string[]; onChange: (ids: string[]) => void; error?: string }) {
  const { data } = useSWR("promo-categories", () => unwrap(listCategories()), { revalidateOnFocus: false });
  const all = useMemo(() => flatten(data ?? []), [data]);
  const labels = useMemo(() => Object.fromEntries(all.map((o) => [o.id, o.label])), [all]);
  return <MultiSelect label={label} value={value} onChange={onChange} labels={labels} error={error} placeholder="Search categories…" search={async (q) => all.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())).slice(0, 50)} />;
}
