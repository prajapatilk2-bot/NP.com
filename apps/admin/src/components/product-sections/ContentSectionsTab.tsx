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
import { Eye, EyeOff, GripVertical, LayoutTemplate, Monitor, Plus } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import {
  type ProductSection, type SectionTemplate,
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
