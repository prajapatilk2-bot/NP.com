"use client";

import { CTA_STYLES, type Draft, type HeaderConfig } from "@/lib/nav";
import { LinkPicker } from "@/components/cms/LinkPicker";
import { type LinkTarget } from "@nutropact/blocks";
import { ColorField, TextField, Toggle } from "./fields";
import { Input } from "@/components/ui/FormField";
import { ItemsEditor } from "./ItemsEditor";

export function HeaderTab({ draft, onChange, bad }: { draft: Draft; onChange: (d: Draft) => void; bad: Set<string> }) {
  const cfg = draft.config as HeaderConfig;
  const setCfg = (p: Partial<HeaderConfig>) => onChange({ ...draft, config: { ...cfg, ...p } });
  const a = cfg.announcement, c = cfg.cta, mm = cfg.megaMenu;
  const announcementHref = typeof a.href === "string" ? { type: "url", url: a.href, newTab: false } : (a.href as LinkTarget | null);
  const ctaHref = typeof c.href === "string" ? { type: "url", url: c.href, newTab: false } : (c.href as LinkTarget | null);
  const onAnnouncementLink = (v: any) => setCfg({ announcement: { ...a, href: v } });
  const onCtaLink = (v: any) => setCfg({ cta: { ...c, href: v } });
  const addMegaColumn = () => setCfg({ megaMenu: { ...mm, items: [...mm.items, { heading: "", links: [] }] } });
  const removeMegaColumn = (i: number) => setCfg({ megaMenu: { ...mm, items: mm.items.filter((_, j) => j !== i) } });
  const updateMegaHeading = (i: number, v: string) => {
    const items = [...mm.items]; items[i] = { ...items[i], heading: v } as { heading: string; links: { label: string; href: string }[] }; setCfg({ megaMenu: { ...mm, items } });
  };
  const addMegaLink = (i: number) => {
    const items = [...mm.items]; const col = items[i] ?? { heading: "", links: [] }; items[i] = { ...col, links: [...col.links, { label: "", href: "" }] } as { heading: string; links: { label: string; href: string }[] }; setCfg({ megaMenu: { ...mm, items } });
  };
  const removeMegaLink = (ci: number, li: number) => {
    const items = [...mm.items]; const col = items[ci]; if (!col) return; items[ci] = { ...col, links: col.links.filter((_, j) => j !== li) } as { heading: string; links: { label: string; href: string }[] }; setCfg({ megaMenu: { ...mm, items } });
  };
  const updateMegaLink = (ci: number, li: number, field: "label" | "href", v: string) => {
    const items = [...mm.items]; const col = items[ci]; if (!col) return; items[ci] = { ...col, links: col.links.map((l, j) => j === li ? { ...l, [field]: v } : l) } as { heading: string; links: { label: string; href: string }[] }; setCfg({ megaMenu: { ...mm, items } });
  };
  return (
    <div className="space-y-5">
      <section className="card space-y-3 p-4">
        <div className="flex items-center justify-between"><h3 className="font-semibold text-secondary">Announcement bar</h3><Toggle label="Enabled" checked={a.enabled} onChange={(v) => setCfg({ announcement: { ...a, enabled: v } })} /></div>
        <div className="flex flex-wrap gap-3">
          <TextField label="Text" value={a.text} onChange={(v) => setCfg({ announcement: { ...a, text: v } })} placeholder="Free shipping on orders above ₹999" className="min-w-[14rem]" />
          <LinkPicker value={announcementHref} onChange={onAnnouncementLink} disabled={!a.enabled} />
        </div>
        <div className="flex flex-wrap gap-6">
          <ColorField label="Background colour" value={a.bgColor} onChange={(v) => setCfg({ announcement: { ...a, bgColor: v } })} />
          <ColorField label="Text colour" value={a.textColor} onChange={(v) => setCfg({ announcement: { ...a, textColor: v } })} />
        </div>
        <div className="rounded-md px-3 py-2 text-center text-xs font-medium" style={{ background: a.bgColor, color: a.textColor }}>{a.text || "Preview of your announcement"}</div>
      </section>

      <section className="card space-y-3 p-4">
        <div className="flex items-center justify-between"><h3 className="font-semibold text-secondary">Header CTA button</h3><Toggle label="Enabled" checked={c.enabled} onChange={(v) => setCfg({ cta: { ...c, enabled: v } })} /></div>
        <div className="flex flex-wrap items-start gap-3">
          <TextField label="Label" value={c.label} onChange={(v) => setCfg({ cta: { ...c, label: v } })} placeholder="Shop now" className="min-w-[8rem]" />
          <LinkPicker value={ctaHref} onChange={onCtaLink} disabled={!c.enabled} />
          <label className="block text-xs text-zinc-500">Style
            <select value={c.style} onChange={(e) => setCfg({ cta: { ...c, style: e.target.value as HeaderConfig["cta"]["style"] } })} className="mt-1 block rounded-md border border-zinc-300 px-2 py-1.5 text-sm text-secondary">
              {CTA_STYLES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section className="card space-y-3 p-4">
        <div className="flex items-center justify-between"><h3 className="font-semibold text-secondary">Mega menu</h3><Toggle label="Enabled" checked={mm.enabled} onChange={(v) => setCfg({ megaMenu: { ...mm, enabled: v } })} /></div>
        <div className="flex gap-3">
          <div className="flex-1">
            <label className="block text-sm font-medium text-zinc-700 mb-1">Columns</label>
            <select className="input w-full" value={mm.columns} onChange={(e) => setCfg({ megaMenu: { ...mm, columns: Number(e.target.value) } })}>
              {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        </div>
        {mm.items.map((col, ci) => (
          <div key={ci} className="rounded-lg border border-zinc-200 p-3 space-y-2">
            <div className="flex items-center gap-2">
              <Input label={`Column ${ci + 1} heading`} value={col.heading} onChange={(e) => updateMegaHeading(ci, e.target.value)} />
              <button type="button" onClick={() => removeMegaColumn(ci)} className="text-zinc-400 hover:text-red-500">Remove</button>
            </div>
            {col.links.map((link, li) => (
              <div key={li} className="flex gap-2">
                <Input label="Label" value={link.label} onChange={(e) => updateMegaLink(ci, li, "label", e.target.value)} className="flex-1" />
                <Input label="URL" value={link.href} onChange={(e) => updateMegaLink(ci, li, "href", e.target.value)} className="flex-1" placeholder="/shop/..." />
                <button type="button" onClick={() => removeMegaLink(ci, li)} className="text-zinc-400 hover:text-red-500">✕</button>
              </div>
            ))}
            <button type="button" onClick={() => addMegaLink(ci)} className="text-xs text-primary hover:bg-primary/5 rounded px-2 py-1">+ Add link</button>
          </div>
        ))}
        <button type="button" onClick={addMegaColumn} className="text-xs text-primary hover:bg-primary/5 rounded px-2 py-1">+ Add column</button>
      </section>

      <section className="space-y-2">
        <h3 className="font-semibold text-secondary">Menu items</h3>
        <ItemsEditor items={draft.items} onChange={(items) => onChange({ ...draft, items })} bad={bad} opts={{ badges: true, children: true, icons: true, hrefRequired: true, noun: "item" }} />
      </section>
    </div>
  );
}
