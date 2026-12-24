"use client";

import { ArrowDown, ArrowUp, Columns3, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { blankItem, MAX_FOOTER_COLUMNS, PAYMENT_BADGES, SOCIALS, type Draft, type FooterConfig, type Item } from "@/lib/nav";
import { LinkPicker } from "@/components/cms/LinkPicker";
import { type LinkTarget } from "@nutropact/blocks";
import { ColorField, TextField, Toggle } from "./fields";
import { ItemsEditor } from "./ItemsEditor";

const SOCIAL_ICON: Record<string, string> = { instagram: "📸", facebook: "📘", twitter: "𝕏", youtube: "▶️", whatsapp: "💬", linkedin: "💼", pinterest: "📌", snapchat: "👻", tiktok: "🎵" };

export function FooterTab({ draft, onChange, bad }: { draft: Draft; onChange: (d: Draft) => void; bad: Set<string> }) {
  const cfg = draft.config as FooterConfig;
  const setCfg = (p: Partial<FooterConfig>) => onChange({ ...draft, config: { ...cfg, ...p } });
  const cols = draft.items;
  const setCols = (items: Item[]) => onChange({ ...draft, items });
  const moveCol = (i: number, d: -1 | 1) => { const n = [...cols]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j]!, n[i]!]; setCols(n); };
  const ct = cfg.contact, bt = cfg.bottom;
  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <div className="flex items-center justify-between"><h3 className="font-semibold text-secondary">Link columns ({cols.length}/{MAX_FOOTER_COLUMNS})</h3>
          <Button size="sm" variant="outline" disabled={cols.length >= MAX_FOOTER_COLUMNS} onClick={() => setCols([...cols, blankItem()])}><Plus className="mr-1 h-4 w-4" /> Add column</Button></div>
        {cols.length === 0 ? (
          <div className="flex flex-col items-center rounded-lg border border-dashed border-zinc-300 px-4 py-6 text-center text-sm text-zinc-500"><Columns3 className="mb-2 h-7 w-7 text-zinc-400" aria-hidden />No columns yet. Click + Add column</div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {cols.map((col, i) => (
              <div key={col.key} className={`card space-y-3 p-4 ${bad.has(col.key) ? "ring-1 ring-red-300" : ""}`}>
                <div className="flex items-end gap-2">
                  <TextField label="Column heading" value={col.label} onChange={(v) => setCols(cols.map((c, j) => (j === i ? { ...c, label: v } : c)))} invalid={bad.has(col.key) && !col.label.trim()} />
                  <button type="button" aria-label="Move column up" disabled={i === 0} onClick={() => moveCol(i, -1)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" aria-label="Move column down" disabled={i === cols.length - 1} onClick={() => moveCol(i, 1)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                  <button type="button" aria-label="Remove column" onClick={() => setCols(cols.filter((_, j) => j !== i))} className="rounded p-1.5 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
                </div>
                <ItemsEditor items={col.children} onChange={(children) => setCols(cols.map((c, j) => (j === i ? { ...c, children } : c)))} bad={bad} depth={2} opts={{ hrefRequired: true, noun: "link", useLinkPicker: true }} />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card space-y-3 p-4">
        <h3 className="font-semibold text-secondary">Social links</h3>
        <div className="grid gap-2 md:grid-cols-2">
          {SOCIALS.map((s) => {
            const v = cfg.social[s.key];
            const socialUrl = typeof v.url === "string" ? { type: "url", url: v.url, newTab: false } : (v.url as LinkTarget | null);
            const onSocialLink = (nv: any) => setCfg({ social: { ...cfg.social, [s.key]: { ...v, url: nv } } });
            return (
              <div key={s.key} className="flex items-end gap-2 rounded-md border border-zinc-200 p-2">
                <span className="pb-1.5 text-lg" aria-hidden>{SOCIAL_ICON[s.key]}</span>
                <LinkPicker value={socialUrl} onChange={onSocialLink} disabled={!v.enabled} />
                <div className="pb-1.5"><Toggle label={`${s.label} enabled`} checked={v.enabled} onChange={(e) => setCfg({ social: { ...cfg.social, [s.key]: { ...v, enabled: e } } })} /></div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card space-y-3 p-4">
        <h3 className="font-semibold text-secondary">Contact info</h3>
        <div className="flex items-start gap-3"><label className="block flex-1 text-xs text-zinc-500">Address
          <textarea rows={3} value={ct.address} onChange={(e) => setCfg({ contact: { ...ct, address: e.target.value } })} className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm text-secondary" /></label>
          <Toggle label="Show" checked={ct.showAddress} onChange={(v) => setCfg({ contact: { ...ct, showAddress: v } })} /></div>
        <div className="flex items-end gap-3"><TextField label="Phone" value={ct.phone} onChange={(v) => setCfg({ contact: { ...ct, phone: v } })} /><Toggle label="Show" checked={ct.showPhone} onChange={(v) => setCfg({ contact: { ...ct, showPhone: v } })} /></div>
        <div className="flex items-end gap-3"><TextField label="Email" type="email" value={ct.email} onChange={(v) => setCfg({ contact: { ...ct, email: v } })} /><Toggle label="Show" checked={ct.showEmail} onChange={(v) => setCfg({ contact: { ...ct, showEmail: v } })} /></div>
      </section>

      <section className="card space-y-3 p-4">
        <h3 className="font-semibold text-secondary">Bottom bar</h3>
        <TextField label="Copyright text" value={bt.copyright} onChange={(v) => setCfg({ bottom: { ...bt, copyright: v } })} />
        <p className="text-xs text-zinc-500">Use <code>{"{year}"}</code> for the current year. Preview: {bt.copyright.replaceAll("{year}", String(new Date().getFullYear()))}</p>
        <Toggle label="Show payment badges" checked={bt.showPayments} onChange={(v) => setCfg({ bottom: { ...bt, showPayments: v } })} />
        {bt.showPayments && (
          <div className="flex flex-wrap gap-3">
            {PAYMENT_BADGES.map((p) => (
              <label key={p.key} className="flex items-center gap-1.5 text-sm text-secondary">
                <input type="checkbox" checked={bt.payments.includes(p.key)} onChange={(e) => setCfg({ bottom: { ...bt, payments: e.target.checked ? [...bt.payments, p.key] : bt.payments.filter((x) => x !== p.key) } })} /> {p.label}
              </label>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
