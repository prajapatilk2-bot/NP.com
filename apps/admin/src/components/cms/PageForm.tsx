"use client";

import type { Block, BlockType } from "@nutropact/blocks";
import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/context/ToastContext";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/FormField";
import { Switch } from "@/components/ui/Switch";
import { Modal } from "@/components/ui/Modal";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { createPage, updatePage, publishPage, unpublishPage, duplicatePage, listRevisions, restoreRevision, getPagePreviewToken } from "@/lib/api/cms";
import { unwrap } from "@/lib/api/client";
import { slugify } from "@/lib/format";
import type { CmsPage } from "@/types/api";
import { BlockEditor, defaultBlock } from "@/components/product-sections/BlockEditor";
import { BlockTypeMenu } from "@/components/product-sections/BlockTypeMenu";
import { MediaField } from "@/components/media/MediaField";
import { Monitor, RefreshCw, Smartphone, Tablet, Trash2 } from "lucide-react";

type Viewport = "desktop" | "tablet" | "mobile";
const VIEWPORTS: { id: Viewport; label: string; width: number }[] = [
  { id: "desktop", label: "Desktop", width: 1280 },
  { id: "tablet", label: "Tablet", width: 768 },
  { id: "mobile", label: "Mobile", width: 390 },
];

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "DRAFT", label: "Draft" },
  { value: "PUBLISHED", label: "Publish" },
  { value: "SCHEDULED", label: "Schedule" },
  { value: "ARCHIVED", label: "Archived" },
];

const LAYOUT_OPTIONS: { value: string; label: string }[] = [
  { value: "contained", label: "Contained" },
  { value: "full-width", label: "Full-width" },
];

export function PageForm({ page }: { page?: CmsPage }) {
  const router = useRouter();
  const { addToast } = useToast();
  const isEdit = !!page;
  const [id, setId] = useState<string | null>(page?.id ?? null);

  const [title, setTitle] = useState(page?.title ?? "");
  const [slug, setSlug] = useState(page?.slug ?? "");
  const [status, setStatus] = useState(page?.status ?? "DRAFT");
  const [publishAt, setPublishAt] = useState(page?.publishAt ?? "");
  const [seoTitle, setSeoTitle] = useState(page?.seoTitle ?? "");
  const [seoDescription, setSeoDescription] = useState(page?.seoDescription ?? "");
  const [ogImageMediaId, setOgImageMediaId] = useState(page?.ogImageMediaId ?? null);
  const [noindex, setNoindex] = useState(page?.noindex ?? false);
  const [showHeader, setShowHeader] = useState(page?.showHeader ?? true);
  const [showFooter, setShowFooter] = useState(page?.showFooter ?? true);
  const [isHomepage, setIsHomepage] = useState(page?.isHomepage ?? false);
  const [layout, setLayout] = useState(page?.layout ?? "contained");
  const [blocks, setBlocks] = useState<Block[]>((page?.blocks ?? []) as Block[]);
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [previewViewport, setPreviewViewport] = useState<Viewport>("desktop");
  const [previewToken, setPreviewToken] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<Array<{ id: string; createdAt: string; createdBy: string | null }>>([]);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);

  // Auto-generate slug from title on new pages.
  useEffect(() => {
    if (!isEdit && title) setSlug(slugify(title));
  }, [isEdit, title]);

  const currentViewport = VIEWPORTS.find((v) => v.id === previewViewport)!;

  const loadPreviewToken = useCallback(async () => {
    if (!id) return;
    try {
      const t = await unwrap(getPagePreviewToken(id));
      setPreviewToken(t.token);
    } catch { setPreviewToken(null); }
  }, [id]);

  // Load preview token once we have a page id (after create or on edit mount).
  useEffect(() => {
    if (id) void loadPreviewToken();
  }, [id, loadPreviewToken]);

  async function loadRevisions() {
    if (!id) return;
    try {
      const data = await unwrap(listRevisions(id));
      setRevisions(data);
    } catch { addToast("Failed to load revisions", "error"); }
  }

  const storefront = (process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "").replace(/\/$/, "");
  const previewUrl = previewToken && storefront ? `${storefront}/preview/page/${encodeURIComponent(previewToken)}` : null;

  const blocksWithTypes = blocks.map((b, i) => ({ ...b, _i: i }));

  const handleAddBlock = (type: BlockType) => setBlocks((cur) => [...cur, defaultBlock(type)]);

  const handleUpdateBlock = (i: number, block: Block) => setBlocks((cur) => { const next = [...cur]; next[i] = block; return next; });

  const handleRemoveBlock = (i: number) => setBlocks((cur) => cur.filter((_, idx) => idx !== i));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body: any = {
        title, slug, status,
        ...(publishAt ? { publishAt } : {}),
        seoTitle: seoTitle || undefined,
        seoDescription: seoDescription || undefined,
        ogImageMediaId,
        noindex, showHeader, showFooter, isHomepage, layout,
        blocks,
      };
      if (status === "PUBLISHED" && !publishAt) body.publishedAt = new Date().toISOString();
      const r = isEdit ? await unwrap(updatePage(id!, body)) : await unwrap(createPage(body));
      setId(r.id);
      if (!isEdit) router.push(`/cms/pages/${r.id}/edit`);
      addToast("Page saved", "success");
      void loadPreviewToken();
    } catch (e: any) { addToast(e?.message ?? "Save failed", "error"); }
    finally { setSaving(false); }
  };

  const handlePublish = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await unwrap(publishPage(id));
      setStatus("PUBLISHED");
      addToast("Page published", "success");
      void loadPreviewToken();
    } catch (e: any) { addToast(e?.message ?? "Publish failed", "error"); }
    finally { setSaving(false); }
  };

  const handleUnpublish = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await unwrap(unpublishPage(id));
      setStatus("DRAFT");
      addToast("Page unpublished", "success");
    } catch (e: any) { addToast(e?.message ?? "Unpublish failed", "error"); }
    finally { setSaving(false); }
  };

  const handleDuplicate = async () => {
    if (!id) return;
    setSaving(true);
    try {
      const r = await unwrap(duplicatePage(id));
      addToast("Page duplicated", "success");
      router.push(`/cms/pages/${r.id}/edit`);
    } catch (e: any) { addToast(e?.message ?? "Duplicate failed", "error"); }
    finally { setSaving(false); }
  };

  const handleRestoreRevision = async (revisionId: string) => {
    if (!id) return;
    setRestoring(revisionId);
    try {
      await unwrap(restoreRevision(id, revisionId));
      setRevisionsOpen(false);
      addToast("Revision restored", "success");
      void loadRevisions();
    } catch (e: any) { addToast(e?.message ?? "Restore failed", "error"); }
    finally { setRestoring(null); }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="card max-w-5xl space-y-6 p-6">
      <div className="flex flex-col lg:flex-row lg:items-start lg:gap-6">
        <div className="flex-1 space-y-4">
          <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <Input label="Slug" value={slug} onChange={(e) => setSlug(e.target.value)} required />
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="block text-sm font-medium text-zinc-700 mb-1">Status</label>
              <select className="input w-full" value={status} onChange={(e) => setStatus(e.target.value as any)}>
                {STATUS_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium text-zinc-700 mb-1">Publish at</label>
              <input type="datetime-local" className="input w-full" value={publishAt} onChange={(e) => setPublishAt(e.target.value)} />
            </div>
          </div>
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="block text-sm font-medium text-zinc-700 mb-1">Layout</label>
              <select className="input w-full" value={layout} onChange={(e) => setLayout(e.target.value as any)}>
                {LAYOUT_OPTIONS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
              </select>
            </div>
            <div className="flex items-end">
              <Switch label="No index" checked={noindex} onCheckedChange={setNoindex} />
            </div>
          </div>
          <div className="flex gap-3">
            <div className="flex-1">
              <Switch label="Show header" checked={showHeader} onCheckedChange={setShowHeader} />
            </div>
            <div className="flex-1">
              <Switch label="Show footer" checked={showFooter} onCheckedChange={setShowFooter} />
            </div>
            <div className="flex-1">
              <Switch label="Is homepage" checked={isHomepage} onCheckedChange={setIsHomepage} />
            </div>
          </div>
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-zinc-600">SEO</h3>
            <Input label="SEO title" value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} />
            <Textarea label="SEO description" value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} rows={2} />
            <MediaField label="OG image" kind="image" value={{ mediaId: ogImageMediaId ?? undefined, externalUrl: undefined }} onChange={(v) => setOgImageMediaId(v.mediaId ?? null)} />
          </div>
        </div>

        <div className="flex-1 w-[calc(100%-260px)] space-y-4">
          {/* Block editor */}
          <div className="rounded-lg border border-zinc-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 bg-zinc-50">
              <h3 className="text-sm font-semibold text-zinc-600">Blocks</h3>
              <BlockTypeMenu onSelect={handleAddBlock} />
            </div>
            <div className="divide-y divide-zinc-200">
              {blocks.length === 0 && (
                <div className="py-12 text-center text-sm text-zinc-400">No blocks yet. Click “Add block” to start building the page.</div>
              )}
              {blocks.map((block, i) => (
                <div key={block.id} className="rounded-xl border border-zinc-200 bg-white shadow-sm p-3">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-medium text-zinc-500 truncate" title={block.type}>{block.type}</span>
                    <button type="button" onClick={() => handleRemoveBlock(i)} className="text-zinc-400 hover:text-red-500"><Trash2 className="h-4 w-4" /></button>
                  </div>
                  <BlockEditor block={block} onChange={(b) => handleUpdateBlock(i, b)} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* SEO panel is above with the form; Preview below */}
      <div className="flex items-center justify-between pt-4 border-t border-zinc-200">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${showPreview ? "bg-primary/10 text-primary" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"}`}
          >
            <Monitor className="h-3.5 w-3.5" />
            {showPreview ? "Hide preview" : "Show preview"}
          </button>
          {id && (
            <button type="button" onClick={loadPreviewToken} disabled={!previewToken} className="text-xs text-zinc-500"><RefreshCw className="h-3 w-3" /></button>
          )}
        </div>
        <RequireRole role={WRITE_ROLES}><div className="flex gap-3">
          <Button type="button" variant="outline" disabled={saving || !id} onClick={handleDuplicate}>
            {isEdit ? "Duplicate" : "Duplicate (save first)"}
          </Button>
          <Button type="submit" loading={saving}>{isEdit ? "Save draft" : "Create draft"}</Button>
          {isEdit ? (
            status === "PUBLISHED"
              ? <Button variant="danger" onClick={handleUnpublish} loading={saving}>Unpublish</Button>
              : <Button onClick={handlePublish} loading={saving}>Publish page</Button>
          ) : null}
        </div></RequireRole>
      </div>

      {/* Preview pane */}
      {showPreview && (
        <div className="mt-6 rounded-xl border border-zinc-200 bg-zinc-50 overflow-hidden">
          <div className="flex items-center gap-1 border-b border-zinc-200 bg-white px-3 py-2">
            {VIEWPORTS.map(({ id: v, label, width }) => (
              <button
                key={v}
                type="button"
                onClick={() => setPreviewViewport(v)}
                className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
                  previewViewport === v ? "bg-primary/10 text-primary" : "text-zinc-500 hover:bg-zinc-100"
                }`}
              >
                <span className="h-3.5 w-3.5 shrink-0">{v === "desktop" ? <Monitor className="h-3.5 w-3.5" /> : v === "tablet" ? <Tablet className="h-3.5 w-3.5" /> : <Smartphone className="h-3.5 w-3.5" />}</span>
                {label}
              </button>
            ))}
            <span className="ml-auto text-xs text-zinc-400">{currentViewport.width}px</span>
          </div>
          {!id || !previewToken ? (
            <div className="px-4 py-10 text-center text-sm text-zinc-400">
              Save the page first to enable draft preview.
            </div>
          ) : (
            <div className="overflow-auto bg-zinc-100 p-4" style={{ minHeight: 420 }}>
              <div className="mx-auto overflow-hidden rounded-xl border border-zinc-300 bg-white shadow-sm" style={{ width: currentViewport.width, maxWidth: "100%" }}>
                <iframe src={previewUrl!} key={previewUrl} title="Page preview" className="w-full border-0" style={{ height: 640 }} loading="lazy" />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Revisions drawer */}
      <Modal open={revisionsOpen} onOpenChange={setRevisionsOpen} title="Page revisions">
        <div className="space-y-3">
          {revisions.length === 0 && <p className="text-sm text-zinc-400 py-4">No revisions yet.</p>}
          {revisions.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 p-3">
              <div>
                <p className="text-sm font-medium text-zinc-800">Restored {r.createdAt}</p>
                {r.createdBy && <p className="text-xs text-zinc-500">by {r.createdBy}</p>}
              </div>
              <RequireRole role={WRITE_ROLES}>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleRestoreRevision(r.id)}
                  disabled={restoring === r.id}
                  className="text-xs"
                >
                  {restoring === r.id ? "Restoring…" : "Restore"}
                </Button>
              </RequireRole>
            </div>
          ))}
          <div className="flex justify-end pt-3"><Button type="button" variant="secondary" size="sm" onClick={() => setRevisionsOpen(false)}>Close</Button></div>
        </div>
      </Modal>
    </form>
  );
}
