"use client";

import { ArrowDown, ArrowUp, LayoutTemplate, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/context/ToastContext";
import { listTemplates, type ProductSection, type SectionTemplate, type UpsertSectionInput } from "@/lib/api/product-sections";
import type { PendingSection } from "@/lib/pending-sections";
import { SectionEditor } from "./SectionEditor";

const newKey = () => `pending-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Local-only stand-in for a ProductSection so the real SectionEditor can edit it before the product exists. */
function asSection(p: PendingSection, index: number): ProductSection {
  const i = p.input;
  return {
    id: p.key, productId: "new", title: i.title, subtitle: i.subtitle, anchorSlug: i.anchorSlug, sortOrder: index,
    isVisible: i.isVisible ?? true,
    visibleOn: { mobile: i.visibleOn?.mobile ?? true, tablet: i.visibleOn?.tablet ?? true, desktop: i.visibleOn?.desktop ?? true },
    bgColor: i.bgColor, layout: i.layout ?? "full", blocks: i.blocks ?? [], publishAt: i.publishAt, unpublishAt: i.unpublishAt,
    createdAt: "", updatedAt: "",
  };
}

/**
 * Content Sections for a product that has not been saved yet. Sections stay in form state (and sessionStorage, see ProductForm)
 * and are created right after the product is — nothing is written to the server until then.
 */
export function PendingSectionsTab({ value, onChange }: { value: PendingSection[]; onChange: (v: PendingSection[]) => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [tplOpen, setTplOpen] = useState(false);
  const [templates, setTemplates] = useState<SectionTemplate[] | null>(null);
  const [tplLoading, setTplLoading] = useState(false);
  const { addToast } = useToast();

  const current = value.find((p) => p.key === selected) ?? null;
  const currentIndex = current ? value.indexOf(current) : -1;

  function add(input: UpsertSectionInput) {
    const p: PendingSection = { key: newKey(), input };
    onChange([...value, p]);
    setSelected(p.key);
  }

  function move(index: number, delta: number) {
    const to = index + delta;
    if (to < 0 || to >= value.length) return;
    const next = [...value];
    const [item] = next.splice(index, 1);
    if (item) next.splice(to, 0, item);
    onChange(next);
  }

  async function openTemplates() {
    setTplOpen(true);
    if (templates) return;
    setTplLoading(true);
    try { setTemplates(await listTemplates()); } catch { addToast("Failed to load templates", "error"); } finally { setTplLoading(false); }
  }

  return (
    <div className="space-y-4">
      <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">
        This product isn’t saved yet. Sections you add here are kept in this form and created together with the product when you click <strong>Create product</strong>.
        If anything fails to save you’ll get a chance to retry on the product’s edit page.
      </p>

      <div className="flex flex-col gap-6 md:flex-row">
        <div className="w-full shrink-0 space-y-3 md:w-72">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-600">Sections ({value.length})</h3>
            <div className="flex gap-1">
              <button type="button" onClick={() => void openTemplates()} title="Insert from template" aria-label="Insert from template"
                className="flex items-center rounded-lg bg-zinc-100 px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-200"><LayoutTemplate className="h-3 w-3" /></button>
              <button type="button" onClick={() => setAddOpen(true)}
                className="flex items-center gap-1 rounded-lg bg-primary px-2 py-1 text-xs font-medium text-white hover:bg-primary/90"><Plus className="h-3 w-3" /> Add</button>
            </div>
          </div>
          <div className="space-y-2">
            {value.map((p, i) => (
              <div key={p.key} className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${selected === p.key ? "border-primary bg-primary/5" : "border-zinc-200 bg-white"}`}>
                <button type="button" onClick={() => setSelected(p.key)} className="min-w-0 flex-1 truncate text-left text-sm font-medium text-zinc-800">{p.input.title}</button>
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${p.input.title} up`} className="text-zinc-400 hover:text-zinc-700 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === value.length - 1} aria-label={`Move ${p.input.title} down`} className="text-zinc-400 hover:text-zinc-700 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
              </div>
            ))}
            {value.length === 0 && <p className="py-8 text-center text-sm text-zinc-400">No sections yet. Click Add to create one.</p>}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          {current ? (
            <SectionEditor
              key={current.key}
              section={asSection(current, currentIndex)}
              pending
              onSave={async (input) => { onChange(value.map((p) => (p.key === current.key ? { ...p, input } : p))); }}
              onPublish={async () => undefined}
              onDelete={async () => { onChange(value.filter((p) => p.key !== current.key)); setSelected(null); }}
            />
          ) : (
            <div className="flex h-64 items-center justify-center rounded-xl border-2 border-dashed border-zinc-200 text-sm text-zinc-400">Select a section to edit, or add a new one.</div>
          )}
        </div>
      </div>

      <Modal open={addOpen} onOpenChange={setAddOpen} title="Add section">
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-zinc-700" htmlFor="pending-section-title">Section title</label>
            <input id="pending-section-title" className="input w-full" value={title} autoFocus placeholder="e.g. How to Use"
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && title.trim()) { e.preventDefault(); add({ title: title.trim(), blocks: [] }); setTitle(""); setAddOpen(false); } }} />
          </div>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="button" disabled={!title.trim()} onClick={() => { add({ title: title.trim(), blocks: [] }); setTitle(""); setAddOpen(false); }}>Add section</Button>
          </div>
        </div>
      </Modal>

      <Modal open={tplOpen} onOpenChange={setTplOpen} title="Insert from template">
        <div className="space-y-3">
          {tplLoading && <div className="flex justify-center py-8"><Spinner /></div>}
          {!tplLoading && templates?.length === 0 && <p className="py-8 text-center text-sm text-zinc-400">No templates saved yet.</p>}
          {templates?.map((t) => (
            <button key={t.id} type="button" className="w-full rounded-xl border border-zinc-200 bg-white p-4 text-left transition-colors hover:border-primary hover:bg-primary/5"
              onClick={() => { add({ title: t.name, blocks: t.blocks }); setTplOpen(false); }}>
              <p className="font-medium text-zinc-800">{t.name}</p>
              {t.description && <p className="mt-0.5 text-sm text-zinc-500">{t.description}</p>}
              <p className="mt-1 text-xs text-zinc-400">{t.blocks.length} block{t.blocks.length === 1 ? "" : "s"}</p>
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}
