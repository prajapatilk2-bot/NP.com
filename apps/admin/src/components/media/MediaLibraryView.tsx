"use client";

import { Copy, FileVideo, ImageOff, Loader2, Trash2, UploadCloud } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { deleteMedia, listMedia, uploadMedia, type Media, type MediaKind } from "@/lib/api/media";
import { cn } from "@/lib/cn";

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}

function MediaCard({ item, onDelete }: { item: Media; onDelete: () => void }) {
  const [broken, setBroken] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);

  async function handleDelete() {
    if (!confirm("Delete this media? It may still be in use on the site.")) return;
    setDeleting(true);
    await deleteMedia(item.id);
    onDelete();
  }

  function copy() {
    void navigator.clipboard.writeText(item.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="group relative overflow-hidden rounded-lg border border-zinc-200 bg-white">
      <div className="flex h-28 items-center justify-center bg-zinc-50">
        {item.kind === "VIDEO"
          ? <FileVideo className="h-10 w-10 text-zinc-300" aria-hidden />
          : broken
            ? <ImageOff className="h-8 w-8 text-zinc-300" aria-hidden />
            /* eslint-disable-next-line @next/next/no-img-element */
            : <img src={item.url} alt={item.alt ?? ""} className="h-full w-full object-cover" onError={() => setBroken(true)} />}
      </div>
      <div className="p-2 text-xs text-zinc-500">
        <p className="truncate font-medium text-zinc-800">{item.mimeType ?? item.kind}</p>
        {item.width && item.height && <p>{item.width}×{item.height}</p>}
        {item.sizeBytes && <p>{formatBytes(item.sizeBytes)}</p>}
      </div>
      <div className="absolute inset-x-0 top-0 flex items-center justify-end gap-1 p-1 opacity-0 transition-opacity group-hover:opacity-100">
        <button type="button" onClick={copy} title="Copy URL"
          className="rounded bg-black/60 p-1 text-white hover:bg-black/80">
          {copied ? <span className="text-xs px-0.5">✓</span> : <Copy className="h-3.5 w-3.5" aria-hidden />}
        </button>
        <button type="button" onClick={() => void handleDelete()} disabled={deleting} title="Delete"
          className="rounded bg-black/60 p-1 text-white hover:bg-red-600 disabled:opacity-50">
          {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />}
        </button>
      </div>
    </div>
  );
}

export function MediaLibraryView() {
  const [items, setItems] = useState<Media[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [kind, setKind] = useState<MediaKind | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [pct, setPct] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pageSize = 48;

  async function load(p = page, k = kind) {
    setLoading(true);
    const r = await listMedia(p, pageSize, k);
    setLoading(false);
    if (r.error) { setMsg(r.error.message); return; }
    setItems(r.data.items);
    setTotal(r.data.total);
  }

  useEffect(() => { void load(); }, [page, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleUpload(file: File | undefined) {
    if (!file || uploading) return;
    setMsg(null); setUploading(true); setPct(0);
    const r = await uploadMedia(file, setPct);
    setUploading(false);
    if (r.error) { setMsg(r.error.message); return; }
    setItems((prev) => [r.data, ...prev]);
    setTotal((t) => t + 1);
  }

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-900">Media Library</h1>
          <p className="text-sm text-zinc-500">{total} file{total !== 1 ? "s" : ""}</p>
        </div>
        <div className="flex items-center gap-2">
          {/* Kind filter */}
          <select value={kind ?? ""} onChange={(e) => { setKind((e.target.value as MediaKind) || undefined); setPage(1); }}
            className="h-9 rounded-lg border border-zinc-300 bg-white px-2 text-sm">
            <option value="">All</option>
            <option value="IMAGE">Images</option>
            <option value="VIDEO">Videos</option>
          </select>
          <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
            className="flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-50">
            {uploading
              ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {pct}%</>
              : <><UploadCloud className="h-4 w-4" aria-hidden /> Upload</>}
          </button>
          <input ref={fileRef} type="file" accept="image/*,video/mp4,video/webm" className="sr-only"
            onChange={(e) => { void handleUpload(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
      </div>

      {/* Drop zone overlay */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void handleUpload(e.dataTransfer.files?.[0]); }}
        className={cn("rounded-lg border-2 border-dashed p-2 transition-colors", drag ? "border-primary bg-primary/5" : "border-transparent")}>

        {msg && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{msg}</p>}

        {loading
          ? <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-zinc-400" /></div>
          : items.length === 0
            ? <div className="flex h-40 flex-col items-center justify-center text-zinc-400">
                <UploadCloud className="mb-2 h-8 w-8" aria-hidden />
                <p className="text-sm">No media yet — upload or drag a file here</p>
              </div>
            : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {items.map((item) => (
                  <MediaCard key={item.id} item={item} onDelete={() => { void load(); }} />
                ))}
              </div>}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex justify-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}
            className="rounded-lg border border-zinc-300 px-3 py-1 text-sm disabled:opacity-40">Prev</button>
          <span className="px-2 py-1 text-sm text-zinc-500">{page} / {totalPages}</span>
          <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}
            className="rounded-lg border border-zinc-300 px-3 py-1 text-sm disabled:opacity-40">Next</button>
        </div>
      )}
    </div>
  );
}
