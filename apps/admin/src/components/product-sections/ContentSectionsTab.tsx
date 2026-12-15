"use client";

import { type Block } from "@nutropact/blocks";
import {
  DndContext, type DragEndEvent, KeyboardSensor, PointerSensor,
  closestCenter, useSensor, useSensors,
} from "@dnd-kit/core";
import {
  SortableContext, sortableKeyboardCoordinates, useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Copy, Eye, EyeOff, GripVertical, LayoutTemplate, Monitor, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { listProducts } from "@/lib/api/products";
import { clearPending, flushPending, loadPending, type PendingSection } from "@/lib/pending-sections";
import {
  type ProductSection, type SectionTemplate,
  copySections,
  createSection,
  deleteSection,
  listSections,
  listTemplates,
  publishDraft,
  reorderSections,
  saveDraft,
  sectionsSWRKey,
} from "@/lib/api/product-sections";
import { PreviewPane } from "./PreviewPane";
import { SectionEditor } from "./SectionEditor";

// ─── Sortable row ─────────────────────────────────────────────────────────────

function SortableRow({
  section,
  selected,
  onSelect,
}: {
  section: ProductSection;
  selected: boolean;
  onSelect: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: section.id });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
      className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-colors ${selected ? "border-primary bg-primary/5" : "border-zinc-200 bg-white hover:border-zinc-300"}`}
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && onSelect()}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        className="cursor-grab text-zinc-300 hover:text-zinc-500 active:cursor-grabbing"
        onClick={(e) => e.stopPropagation()}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <span className="flex-1 font-medium text-zinc-800">{section.title}</span>
      {section.draftOf && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-700">draft</span>}
      {section.isVisible ? (
        <Eye className="h-4 w-4 text-zinc-400" />
      ) : (
        <EyeOff className="h-4 w-4 text-zinc-300" />
      )}
    </div>
  );
}

// ─── Main tab ─────────────────────────────────────────────────────────────────

export function ContentSectionsTab({ productId, productSlug }: { productId: string; productSlug?: string }) {
  const { data: sections, mutate } = useSWR(sectionsSWRKey(productId), () => listSections(productId));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [templates, setTemplates] = useState<SectionTemplate[] | null>(null);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const { addToast } = useToast();

  // Sections typed on the "new product" form that failed to save right after the product was created.
  const [stranded, setStranded] = useState<PendingSection[]>([]);
  useEffect(() => { setStranded(loadPending(productId)); }, [productId]);

  // Copy from another product
  const [copyOpen, setCopyOpen] = useState(false);
  const [productQ, setProductQ] = useState("");
  const [productHits, setProductHits] = useState<Array<{ id: string; name: string }>>([]);
  const [fromProduct, setFromProduct] = useState<{ id: string; name: string } | null>(null);
  const [fromSections, setFromSections] = useState<ProductSection[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [copyBusy, setCopyBusy] = useState(false);

  useEffect(() => {
    if (!copyOpen || fromProduct) return;
    let live = true;
    const t = setTimeout(() => {
      void listProducts({ search: productQ || undefined, limit: 10 }).then((r) => {
        if (live && !r.error) setProductHits(r.data.data.filter((p) => p.id !== productId).map((p) => ({ id: p.id, name: p.name })));
      });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [copyOpen, productQ, fromProduct, productId]);

  async function chooseSource(p: { id: string; name: string }) {
    setFromProduct(p); setFromSections(null); setPicked(new Set());
    try {
      const all = await listSections(p.id);
      const live = all.filter((s) => !s.draftOf).sort((a, b) => a.sortOrder - b.sortOrder);
      setFromSections(live);
      setPicked(new Set(live.map((s) => s.id)));
    } catch { addToast("Failed to load that product's sections", "error"); setFromProduct(null); }
  }

  async function handleCopy() {
    if (!fromProduct || picked.size === 0) return;
    setCopyBusy(true);
    try {
      const made = await copySections(productId, { fromProductId: fromProduct.id, sectionIds: [...picked] });
      await mutate();
      addToast(`Copied ${made.length} section${made.length === 1 ? "" : "s"} from ${fromProduct.name}`, "success");
      setCopyOpen(false); setFromProduct(null); setProductQ("");
    } catch { addToast("Copy failed — nothing was changed", "error"); } finally { setCopyBusy(false); }
  }

  async function retryStranded() {
    setSaving(true);
    try {
      const { failed } = await flushPending(productId, stranded);
      setStranded(failed);
      await mutate();
      addToast(failed.length ? `${failed.length} section(s) still failed to save` : "All sections saved", failed.length ? "error" : "success");
    } finally { setSaving(false); }
  }

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const liveItems = sections?.filter((s) => !s.draftOf) ?? [];
  const selectedSection = sections?.find((s) => s.id === selectedId) ?? null;

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = liveItems.map((s) => s.id);
    const oldIdx = ids.indexOf(active.id as string);
    const newIdx = ids.indexOf(over.id as string);
    const next = [...ids];
    const spliced = next.splice(oldIdx, 1);
    if (!spliced[0]) return;
    next.splice(newIdx, 0, spliced[0]);
    await mutate(
      async () => {
        await reorderSections(productId, next);
        return listSections(productId);
      },
      { optimisticData: sections },
    );
  }

  async function handleAdd() {
    if (!newTitle.trim()) return;
    setSaving(true);
    try {
      await createSection(productId, { title: newTitle.trim(), blocks: [] as Block[] });
      await mutate();
      setNewTitle("");
      setAddOpen(false);
    } catch {
      addToast("Failed to create section", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleAddFromTemplate(tpl: SectionTemplate) {
    setSaving(true);
    try {
      await createSection(productId, { title: tpl.name, blocks: tpl.blocks });
      await mutate();
      setTemplateOpen(false);
      addToast(`Section "${tpl.name}" added from template`, "success");
    } catch {
      addToast("Failed to add from template", "error");
    } finally {
      setSaving(false);
    }
  }

  async function openTemplates() {
    setTemplatesLoading(true);
    setTemplateOpen(true);
    try {
      const data = await listTemplates();
      setTemplates(data);
    } catch {
      addToast("Failed to load templates", "error");
    } finally {
      setTemplatesLoading(false);
    }
  }

  async function handleSaveDraft(input: Parameters<typeof saveDraft>[2]) {
    if (!selectedId) return;
    setSaving(true);
    try {
      await saveDraft(productId, selectedId, input);
      await mutate();
      addToast("Draft saved", "success");
    } catch {
      addToast("Save failed", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish() {
    if (!selectedId) return;
    setSaving(true);
    try {
      await publishDraft(productId, selectedId);
      await mutate();
      addToast("Section published", "success");
    } catch {
      if (selectedSection) {
        await saveDraft(productId, selectedId, {
          title: selectedSection.title,
          blocks: selectedSection.blocks,
          isVisible: selectedSection.isVisible,
        });
        await publishDraft(productId, selectedId);
        await mutate();
        addToast("Section published", "success");
      } else {
        addToast("Publish failed", "error");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!selectedId) return;
    if (!confirm("Delete this section?")) return;
    setSaving(true);
    try {
      await deleteSection(productId, selectedId);
      setSelectedId(null);
      await mutate();
    } catch {
      addToast("Delete failed", "error");
    } finally {
      setSaving(false);
    }
  }

  if (!sections) return <div className="flex justify-center py-12"><Spinner /></div>;

  return (
    <div className="space-y-4">
      {stranded.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <span className="flex-1">{stranded.length} section{stranded.length === 1 ? "" : "s"} you added while creating this product did not save: {stranded.map((p) => `“${p.input.title}”`).join(", ")}.</span>
          <Button type="button" size="sm" onClick={() => void retryStranded()} disabled={saving}>Retry</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => { if (confirm("Discard these sections?")) { clearPending(productId); setStranded([]); } }}>Discard</Button>
        </div>
      )}

      {/* Top bar with preview toggle */}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${showPreview ? "bg-primary/10 text-primary" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"}`}
        >
          <Monitor className="h-3.5 w-3.5" />
          {showPreview ? "Hide preview" : "Show preview"}
        </button>
      </div>

      <div className="flex gap-6">
        {/* Left: section list */}
        <div className="w-72 shrink-0 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-600">Sections ({liveItems.length})</h3>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setCopyOpen(true)}
                title="Copy sections from another product"
                aria-label="Copy sections from another product"
                className="flex items-center gap-1 rounded-lg bg-zinc-100 px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-200"
              >
                <Copy className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={openTemplates}
                title="Insert from template"
                className="flex items-center gap-1 rounded-lg bg-zinc-100 px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-200"
              >
                <LayoutTemplate className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="flex items-center gap-1 rounded-lg bg-primary px-2 py-1 text-xs font-medium text-white hover:bg-primary/90"
              >
                <Plus className="h-3 w-3" /> Add
              </button>
            </div>
          </div>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={liveItems.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-2">
                {liveItems.map((s) => (
                  <SortableRow
                    key={s.id}
                    section={s}
                    selected={selectedId === s.id}
                    onSelect={() => setSelectedId(s.id)}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
          {liveItems.length === 0 && (
            <p className="text-center text-sm text-zinc-400 py-8">No sections yet. Click Add to create one.</p>
          )}
        </div>

        {/* Right: editor */}
        <div className="flex-1 min-w-0">
          {selectedSection ? (
            <SectionEditor
              key={selectedSection.id}
              section={selectedSection}
              onSave={handleSaveDraft}
              onPublish={handlePublish}
              onDelete={handleDelete}
              saving={saving}
            />
          ) : (
            <div className="flex h-64 items-center justify-center rounded-xl border-2 border-dashed border-zinc-200 text-sm text-zinc-400">
              Select a section to edit, or add a new one.
            </div>
          )}
        </div>
      </div>

      {/* Preview pane */}
      {showPreview && (
        <div className="mt-4">
          <PreviewPane
            productSlug={productSlug}
            anchorSlug={selectedSection?.anchorSlug ?? undefined}
          />
        </div>
      )}

      {/* Add section modal */}
      <Modal open={addOpen} onOpenChange={setAddOpen} title="Add section">
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-zinc-700 mb-1">Section title</label>
            <input
              className="input w-full"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAdd()}
              placeholder="e.g. How to Use"
              autoFocus
            />
          </div>
          <div className="flex gap-3 justify-end">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="button" onClick={handleAdd} disabled={saving || !newTitle.trim()}>
              {saving ? "Creating…" : "Create section"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Copy from another product */}
      <Modal open={copyOpen} onOpenChange={(o) => { setCopyOpen(o); if (!o) setFromProduct(null); }} title="Copy sections from another product">
        <div className="space-y-3">
          {!fromProduct ? (
            <>
              <input className="input w-full" placeholder="Search products…" aria-label="Search products" value={productQ} onChange={(e) => setProductQ(e.target.value)} autoFocus />
              <div className="max-h-64 space-y-1 overflow-y-auto">
                {productHits.map((p) => (
                  <button key={p.id} type="button" onClick={() => void chooseSource(p)} className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-left text-sm hover:border-primary hover:bg-primary/5">{p.name}</button>
                ))}
                {productHits.length === 0 && <p className="py-6 text-center text-sm text-zinc-400">No other products found.</p>}
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-zinc-600">From <strong>{fromProduct.name}</strong> <button type="button" className="ml-1 text-primary hover:underline" onClick={() => setFromProduct(null)}>change</button></p>
              {!fromSections && <div className="flex justify-center py-6"><Spinner /></div>}
              {fromSections?.length === 0 && <p className="py-6 text-center text-sm text-zinc-400">That product has no published sections.</p>}
              <div className="max-h-64 space-y-1 overflow-y-auto">
                {fromSections?.map((s) => (
                  <label key={s.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2 text-sm">
                    <input type="checkbox" checked={picked.has(s.id)} onChange={(e) => setPicked((prev) => { const n = new Set(prev); if (e.target.checked) n.add(s.id); else n.delete(s.id); return n; })} />
                    <span className="flex-1 truncate">{s.title}</span>
                    <span className="text-xs text-zinc-400">{s.blocks.length} block{s.blocks.length === 1 ? "" : "s"}</span>
                  </label>
                ))}
              </div>
              <div className="flex justify-end gap-3">
                <Button type="button" variant="secondary" onClick={() => setCopyOpen(false)}>Cancel</Button>
                <Button type="button" onClick={() => void handleCopy()} disabled={copyBusy || picked.size === 0}>{copyBusy ? "Copying…" : `Copy ${picked.size} section${picked.size === 1 ? "" : "s"}`}</Button>
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* Insert from template modal */}
      <Modal open={templateOpen} onOpenChange={setTemplateOpen} title="Insert from template">
        <div className="space-y-3">
          {templatesLoading && <div className="flex justify-center py-8"><Spinner /></div>}
          {!templatesLoading && templates && templates.length === 0 && (
            <p className="text-center text-sm text-zinc-400 py-8">No templates saved yet. Use "Save as template" in the section editor.</p>
          )}
          {!templatesLoading && templates && templates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="w-full rounded-xl border border-zinc-200 bg-white p-4 text-left hover:border-primary hover:bg-primary/5 transition-colors"
              onClick={() => handleAddFromTemplate(tpl)}
            >
              <p className="font-medium text-zinc-800">{tpl.name}</p>
              {tpl.description && <p className="text-sm text-zinc-500 mt-0.5">{tpl.description}</p>}
              <p className="text-xs text-zinc-400 mt-1">{tpl.blocks.length} block{tpl.blocks.length !== 1 ? "s" : ""}</p>
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}
