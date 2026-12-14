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
import { ChevronDown, ChevronUp, Eye, EyeOff, GripVertical, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { FormField, Input, Textarea } from "@/components/ui/FormField";
import { Switch } from "@/components/ui/Switch";
import type { ProductSection, UpsertSectionInput } from "@/lib/api/product-sections";
import { BLOCK_META, BlockTypeMenu } from "./BlockTypeMenu";
import { BlockEditor, defaultBlock } from "./BlockEditor";

// ─── Sortable block card ──────────────────────────────────────────────────────

function SortableBlockCard({ block, onUpdate, onDelete }: { block: Block; onUpdate: (b: Block) => void; onDelete: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: block.id });
  const [expanded, setExpanded] = useState(true);
  const meta = BLOCK_META[block.type];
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
}

export function SectionEditor({ section, onSave, onPublish, onDelete, saving }: Props) {
  const [title, setTitle] = useState(section.title);
  const [subtitle, setSubtitle] = useState(section.subtitle ?? "");
  const [anchorSlug, setAnchorSlug] = useState(section.anchorSlug ?? "");
  const [isVisible, setIsVisible] = useState(section.isVisible);
  const [bgColor, setBgColor] = useState(section.bgColor ?? "");
  const [blocks, setBlocks] = useState<Block[]>(section.blocks as Block[]);
  const [dirty, setDirty] = useState(false);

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
    await onSave({ title, subtitle: subtitle || undefined, anchorSlug: anchorSlug || undefined, isVisible, bgColor: bgColor || undefined, blocks });
    setDirty(false);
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
      <div className="flex items-center gap-6">
        <Switch label="Visible" checked={isVisible} onCheckedChange={markDirty(setIsVisible)} />
        <FormField label="Background colour">
          <Input value={bgColor} onChange={(e) => markDirty(setBgColor)(e.target.value)} placeholder="#ffffff" className="w-32" />
        </FormField>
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
      <div className="flex items-center gap-3 border-t border-zinc-100 pt-4">
        <Button type="button" onClick={handleSaveDraft} disabled={saving || !dirty} className="flex-1">
          {saving ? "Saving…" : dirty ? "Save draft" : "Saved"}
        </Button>
        <Button type="button" variant="primary" onClick={onPublish} disabled={saving}>
          Publish
        </Button>
        <button type="button" onClick={onDelete} className="ml-auto text-sm text-red-500 hover:underline">
          Delete section
        </button>
      </div>
    </div>
  );
}
