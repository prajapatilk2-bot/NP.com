"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { MAX_QUICK_LINKS, uid, type Draft, type MobileConfig } from "@/lib/nav";
import { LinkPicker } from "@/components/cms/LinkPicker";
import { type LinkTarget } from "@nutropact/blocks";
import { IconPicker, TextField, Toggle, UrlInput } from "./fields";
import { Input } from "@/components/ui/FormField";
import { ItemsEditor } from "./ItemsEditor";

export function MobileTab({ draft, onChange, bad }: { draft: Draft; onChange: (d: Draft) => void; bad: Set<string> }) {
  const cfg = draft.config as MobileConfig;
  const setCfg = (p: Partial<MobileConfig>) => onChange({ ...draft, config: { ...cfg, ...p } });
  const b = cfg.banner, q = cfg.quickLinks;
  const setQ = (n: MobileConfig["quickLinks"]) => setCfg({ quickLinks: n });
  const move = (i: number, d: -1 | 1) => { const n = [...q]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j]!, n[i]!]; setQ(n); };
  const bannerHref = typeof b.href === "string" ? { type: "url", url: b.href, newTab: false } : (b.href as LinkTarget | null);
  const onBannerLink = (v: any) => setCfg({ banner: { ...b, href: v } });
  return (
    <div className="space-y-5">
      <section className="card space-y-3 p-4">
        <div className="flex items-center justify-between"><h3 className="font-semibold text-secondary">Featured banner</h3><Toggle label="Enabled" checked={b.enabled} onChange={(v) => setCfg({ banner: { ...b, enabled: v } })} /></div>
        <div className="flex flex-wrap items-start gap-3">
          <TextField label="Image URL" value={b.imageUrl} onChange={(v) => setCfg({ banner: { ...b, imageUrl: v } })} placeholder="https://res.cloudinary.com/…" className="min-w-[14rem]" invalid={b.enabled && !b.imageUrl.trim()} />
          <LinkPicker value={bannerHref} onChange={onBannerLink} disabled={!b.enabled} />
          <TextField label="Alt text" value={b.alt} onChange={(v) => setCfg({ banner: { ...b, alt: v } })} />
        </div>
        {b.imageUrl.trim() && /^(https?:\/\/|\/)/i.test(b.imageUrl.trim()) && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={b.imageUrl} alt={b.alt || "Banner preview"} className="max-h-32 rounded-md border border-zinc-200 object-cover" />
        )}
      </section>

      <section className="space-y-2">
        <h3 className="font-semibold text-secondary">Mobile menu items</h3>
        <ItemsEditor items={draft.items} onChange={(items) => onChange({ ...draft, items })} bad={bad} opts={{ icons: true, badges: true, hrefRequired: true, noun: "item", useLinkPicker: true }} />
      </section>

      <section className="card space-y-3 p-4">
        <div className="flex items-center justify-between"><h3 className="font-semibold text-secondary">Bottom quick links ({q.length}/{MAX_QUICK_LINKS})</h3>
          <Button size="sm" variant="outline" disabled={q.length >= MAX_QUICK_LINKS} onClick={() => setQ([...q, { key: uid(), icon: "🏠", label: "", href: "" }])}><Plus className="mr-1 h-4 w-4" /> Add quick link</Button></div>
        {q.length === 0 ? <p className="text-center text-sm text-zinc-500">No items yet. Click + Add quick link</p> : (
          <ul className="space-y-2">
            {q.map((l, i) => {
              const linkHref = typeof l.href === "string" ? { type: "url", url: l.href, newTab: false } : (l.href as LinkTarget | null);
              const onQuickLink = (nv: any) => setQ(q.map((x, j) => (j === i ? { ...x, href: nv } : x)));
              return (
                <li key={l.key} className={`flex flex-wrap items-end gap-2 rounded-md border p-2 ${bad.has(l.key) ? "border-red-300" : "border-zinc-200"}`}>
                  <IconPicker value={l.icon} onChange={(v) => setQ(q.map((x, j) => (j === i ? { ...x, icon: v } : x)))} />
                  <TextField label="Label" value={l.label} onChange={(v) => setQ(q.map((x, j) => (j === i ? { ...x, label: v } : x)))} className="min-w-[7rem]" />
                  <LinkPicker value={linkHref} onChange={onQuickLink} />
                <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                <button type="button" aria-label="Move down" disabled={i === q.length - 1} onClick={() => move(i, 1)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                <button type="button" aria-label="Delete quick link" onClick={() => setQ(q.filter((_, j) => j !== i))} className="rounded p-1.5 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card space-y-3 p-4">
        <div className="flex items-center justify-between"><h3 className="font-semibold text-secondary">Bottom bar</h3><Toggle label="Enabled" checked={cfg.bottomBar.enabled} onChange={(v) => setCfg({ bottomBar: { ...cfg.bottomBar, enabled: v } })} /></div>
        {cfg.bottomBar.items.map((it, i) => (
          <div key={i} className="flex gap-2 items-center">
            <Input label={`Item ${i + 1} label`} value={it.label} onChange={(e) => { const items = [...cfg.bottomBar.items]; const cur = items[i] ?? { label: "", href: "", icon: "" }; items[i] = { ...cur, label: e.target.value } as { label: string; href: string; icon: string }; setCfg({ bottomBar: { ...cfg.bottomBar, items } }); }} />
            <LinkPicker value={{ type: "url", url: it.href, newTab: false }} onChange={(v) => { const items = [...cfg.bottomBar.items]; const url = (v as { url?: string })?.url ?? ""; items[i] = { ...items[i], href: url } as { label: string; href: string; icon: string }; setCfg({ bottomBar: { ...cfg.bottomBar, items } }); }} />
            <button type="button" onClick={() => { const items = [...cfg.bottomBar.items]; items.splice(i, 1); setCfg({ bottomBar: { ...cfg.bottomBar, items } }); }} className="text-zinc-400 hover:text-red-500">Remove</button>
          </div>
        ))}
        <button type="button" onClick={() => { const items = [...cfg.bottomBar.items]; items.push({ label: "", href: "", icon: "" } as { label: string; href: string; icon: string }); setCfg({ bottomBar: { ...cfg.bottomBar, items } }); }} className="text-xs text-primary hover:bg-primary/5 rounded px-2 py-1">+ Add item</button>
      </section>
    </div>
  );
}
