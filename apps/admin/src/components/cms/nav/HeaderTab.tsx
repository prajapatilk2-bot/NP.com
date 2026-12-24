"use client";

import { CTA_STYLES, type Draft, type HeaderConfig } from "@/lib/nav";
import { LinkPicker } from "@/components/cms/LinkPicker";
import { type LinkTarget } from "@nutropact/blocks";
import { ColorField, TextField, Toggle } from "./fields";
import { ItemsEditor } from "./ItemsEditor";

export function HeaderTab({ draft, onChange, bad }: { draft: Draft; onChange: (d: Draft) => void; bad: Set<string> }) {
  const cfg = draft.config as HeaderConfig;
  const setCfg = (p: Partial<HeaderConfig>) => onChange({ ...draft, config: { ...cfg, ...p } });
  const a = cfg.announcement, c = cfg.cta;
  const announcementHref = typeof a.href === "string" ? { type: "url", url: a.href, newTab: false } : (a.href as LinkTarget | null);
  const ctaHref = typeof c.href === "string" ? { type: "url", url: c.href, newTab: false } : (c.href as LinkTarget | null);
  const onAnnouncementLink = (v: any) => setCfg({ announcement: { ...a, href: v } });
  const onCtaLink = (v: any) => setCfg({ cta: { ...c, href: v } });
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

      <section className="space-y-2">
        <h3 className="font-semibold text-secondary">Menu items</h3>
        <ItemsEditor items={draft.items} onChange={(items) => onChange({ ...draft, items })} bad={bad} opts={{ badges: true, children: true, icons: true, hrefRequired: true, noun: "item" }} />
      </section>
    </div>
  );
}
