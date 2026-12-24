"use client";

import { type Block, type BlockType } from "@nutropact/blocks";
import {
  DndContext, type DragEndEvent, KeyboardSensor, PointerSensor,
  closestCenter, useSensor, useSensors,
} from "@dnd-kit/core";
import {
  SortableContext, sortableKeyboardCoordinates, useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, ChevronUp, Eye, EyeOff, GripVertical, Save, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { FormField, Input, Textarea } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { createTemplate } from "@/lib/api/product-sections";
import type { ProductSection, UpsertSectionInput } from "@/lib/api/product-sections";
import { BLOCK_META, BlockTypeMenu } from "./BlockTypeMenu";
import { BlockEditor, defaultBlock } from "./BlockEditor";

// ─── Sortable block card ──────────────────────────────────────────────────────

function SortableBlockCard({ block, onUpdate, onDelete }: { block: Block; onUpdate: (b: Block) => void; onDelete: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: block.id });
  const [expanded, setExpanded] = useState(true);
  const meta = BLOCK_META[block.type as keyof typeof BLOCK_META]!;
  const Icon = meta.icon;

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
      className="rounded-xl border border-zinc-200 bg-white shadow-sm"
    >
      <div className="flex items-center gap-2 px-4 py-2.5">
        <button type="button" {...attributes} {...listeners} className="cursor-grab text-zinc-300 hover:text-zinc-500 active:cursor-grabbing">
          <GripVertical className="h-4 w-4" />
        </button>
        <Icon className="h-4 w-4 shrink-0 text-zinc-400" />
        <span className="flex-1 text-sm font-medium text-zinc-700">{meta.label}</span>
        <button type="button" onClick={() => setExpanded((v) => !v)} className="text-zinc-400 hover:text-zinc-600">
          {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        <button type="button" onClick={onDelete} className="text-zinc-400 hover:text-red-500">
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      {expanded && (
        <div className="border-t border-zinc-100 px-4 py-3">
          <BlockEditor block={block} onChange={onUpdate} />
        </div>
      )}
    </div>
  );
}

// ─── Main editor ─────────────────────────────────────────────────────────────

interface Props {
  section: ProductSection;
  onSave: (input: UpsertSectionInput) => Promise<void>;
  onPublish: () => Promise<void>;
  onDelete: () => Promise<void>;
  saving?: boolean;
  /** New-product mode: sections live in the form until the product is created, so there is no draft/publish step. */
  pending?: boolean;
}

export function SectionEditor({ section, onSave, onPublish, onDelete, saving, pending }: Props) {
  const { addToast } = useToast();
  const [title, setTitle] = useState(section.title);
  const [subtitle, setSubtitle] = useState(section.subtitle ?? "");
  const [anchorSlug, setAnchorSlug] = useState(section.anchorSlug ?? "");
  const [isVisible, setIsVisible] = useState(section.isVisible);
  const [bgColor, setBgColor] = useState(section.bgColor ?? "");
  const [blocks, setBlocks] = useState<Block[]>(section.blocks as Block[]);
  const [dirty, setDirty] = useState(false);

  // Per-device visibility
  const [visibleOn, setVisibleOn] = useState({
    desktop: section.visibleOn?.desktop ?? true,
    tablet: section.visibleOn?.tablet ?? true,
    mobile: section.visibleOn?.mobile ?? true,
  });

  // Publish schedule
  const [publishAt, setPublishAt] = useState<string>(
    section.publishAt ? new Date(section.publishAt).toISOString().slice(0, 16) : "",
  );
  const [unpublishAt, setUnpublishAt] = useState<string>(
    section.unpublishAt ? new Date(section.unpublishAt).toISOString().slice(0, 16) : "",
  );

  // Save-as-template modal
  const [templateOpen, setTemplateOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateSaving, setTemplateSaving] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function markDirty<T>(setter: (v: T) => void) {
    return (v: T) => { setter(v); setDirty(true); };
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = blocks.findIndex((b) => b.id === active.id);
    const newIdx = blocks.findIndex((b) => b.id === over.id);
    const next = [...blocks];
    const spliced = next.splice(oldIdx, 1);
    if (!spliced[0]) return;
    next.splice(newIdx, 0, spliced[0]);
    setBlocks(next);
    setDirty(true);
  }

  function addBlock(type: BlockType) {
    setBlocks((bs) => [...bs, defaultBlock(type)]);
    setDirty(true);
  }

  function updateBlock(idx: number, block: Block) {
    const next = [...blocks];
    next[idx] = block;
    setBlocks(next);
    setDirty(true);
  }

  function deleteBlock(idx: number) {
    setBlocks((bs) => bs.filter((_, i) => i !== idx));
    setDirty(true);
  }

  async function handleSaveDraft() {
    await onSave({
      title,
      subtitle: subtitle || undefined,
      anchorSlug: anchorSlug || undefined,
      isVisible,
      visibleOn,
      bgColor: bgColor || undefined,
      blocks,
      publishAt: publishAt || undefined,
      unpublishAt: unpublishAt || undefined,
    });
    setDirty(false);
  }

  async function handleSaveTemplate() {
    if (!templateName.trim()) return;
    setTemplateSaving(true);
    try {
      await createTemplate({ name: templateName.trim(), blocks });
      addToast("Template saved", "success");
      setTemplateOpen(false);
      setTemplateName("");
    } catch {
      addToast("Failed to save template", "error");
    } finally {
      setTemplateSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Section meta */}
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Title *">
          <Input value={title} onChange={(e) => markDirty(setTitle)(e.target.value)} />
        </FormField>
        <FormField label="Anchor slug (for in-page nav)">
          <Input value={anchorSlug} onChange={(e) => markDirty(setAnchorSlug)(e.target.value)} placeholder="how-to-use" />
        </FormField>
      </div>
      <FormField label="Subtitle">
        <Input value={subtitle} onChange={(e) => markDirty(setSubtitle)(e.target.value)} />
      </FormField>

      <div className="flex items-center gap-6 flex-wrap">
        <Switch label="Visible" checked={isVisible} onCheckedChange={markDirty(setIsVisible)} />
        <FormField label="Background colour">
          <Input value={bgColor} onChange={(e) => markDirty(setBgColor)(e.target.value)} placeholder="#ffffff" className="w-32" />
        </FormField>
      </div>

      {/* Per-device visibility */}
      <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 space-y-2">
        <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide">Show on devices</p>
        <div className="flex gap-6">
          <Switch
            label="Desktop"
            checked={visibleOn.desktop}
            onCheckedChange={(v) => { setVisibleOn((s) => ({ ...s, desktop: v })); setDirty(true); }}
          />
          <Switch
            label="Tablet"
            checked={visibleOn.tablet}
            onCheckedChange={(v) => { setVisibleOn((s) => ({ ...s, tablet: v })); setDirty(true); }}
          />
          <Switch
            label="Mobile"
            checked={visibleOn.mobile}
            onCheckedChange={(v) => { setVisibleOn((s) => ({ ...s, mobile: v })); setDirty(true); }}
          />
        </div>
      </div>

      {/* Publish schedule */}
      <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 space-y-3">
        <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide">Publish schedule (optional)</p>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Publish at">
            <Input
              type="datetime-local"
              value={publishAt}
              onChange={(e) => { setPublishAt(e.target.value); setDirty(true); }}
            />
          </FormField>
          <FormField label="Unpublish at">
            <Input
              type="datetime-local"
              value={unpublishAt}
              onChange={(e) => { setUnpublishAt(e.target.value); setDirty(true); }}
            />
          </FormField>
        </div>
      </div>

      {/* Block canvas */}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-3">
            {blocks.map((block, i) => (
              <SortableBlockCard
                key={block.id}
                block={block}
                onUpdate={(b) => updateBlock(i, b)}
                onDelete={() => deleteBlock(i)}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <BlockTypeMenu onSelect={addBlock} />

      {/* Actions */}
      <div className="flex items-center gap-3 border-t border-zinc-100 pt-4 flex-wrap">
        <Button type="button" onClick={handleSaveDraft} disabled={saving || !dirty} className="flex-1">
          {saving ? "Saving…" : dirty ? (pending ? "Apply changes" : "Save draft") : (pending ? "Applied" : "Saved")}
        </Button>
        {!pending && (
          <Button type="button" variant="primary" onClick={onPublish} disabled={saving}>
            Publish
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          onClick={() => setTemplateOpen(true)}
          disabled={blocks.length === 0}
          title="Save blocks as a reusable template"
        >
          <Save className="h-4 w-4 mr-1" /> Save as template
        </Button>
        <button type="button" onClick={onDelete} className="ml-auto text-sm text-red-500 hover:underline">
          Delete section
        </button>
      </div>

      {/* Save-as-template modal */}
      <Modal open={templateOpen} onOpenChange={setTemplateOpen} title="Save as template">
        <div className="space-y-4">
          <p className="text-sm text-zinc-600">Save these {blocks.length} blocks as a reusable template.</p>
          <FormField label="Template name">
            <Input
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSaveTemplate()}
              placeholder="e.g. How-to Steps"
              autoFocus
            />
          </FormField>
          <div className="flex gap-3 justify-end">
            <Button type="button" variant="secondary" onClick={() => setTemplateOpen(false)}>Cancel</Button>
            <Button type="button" onClick={handleSaveTemplate} disabled={templateSaving || !templateName.trim()}>
              {templateSaving ? "Saving…" : "Save template"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
