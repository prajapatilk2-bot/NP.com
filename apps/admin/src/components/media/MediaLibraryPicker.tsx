"use client";

import { FileVideo, ImageOff, Loader2, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { listMedia, type Media, type MediaKind } from "@/lib/api/media";
import { cn } from "@/lib/cn";

const PAGE = 24;

function Thumb({ item, onPick }: { item: Media; onPick: (m: Media) => void }) {
  const [broken, setBroken] = useState(false);
  const label = item.alt || item.mimeType || item.kind;
  return (
    <button type="button" onClick={() => onPick(item)} title={label}
      className="group overflow-hidden rounded-lg border border-zinc-200 bg-white text-left hover:border-primary focus:outline-none focus:ring-2 focus:ring-primary">
      <div className="flex h-24 items-center justify-center bg-zinc-50">
        {item.kind === "VIDEO"
          ? (item.posterUrl /* eslint-disable-next-line @next/next/no-img-element */
              ? <img src={item.posterUrl} alt="" className="h-full w-full object-cover" />
              : <FileVideo className="h-8 w-8 text-zinc-300" aria-hidden />)
          : broken
            ? <ImageOff className="h-6 w-6 text-zinc-300" aria-hidden />
            /* eslint-disable-next-line @next/next/no-img-element */
            : <img src={item.url} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setBroken(true)} />}
      </div>
      <p className="truncate px-2 py-1 text-[11px] text-zinc-600">{label}</p>
    </button>
  );
}

/** "Choose from library": search + kind filter over existing Media records. */
export function MediaLibraryPicker({ open, onOpenChange, kind = "image", onPick }: {
  open: boolean; onOpenChange: (o: boolean) => void; kind?: "image" | "video" | "any"; onPick: (m: Media) => void;
}) {
  const fixed: MediaKind | undefined = kind === "image" ? "IMAGE" : kind === "video" ? "VIDEO" : undefined;
  const [filter, setFilter] = useState<MediaKind | undefined>(fixed);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Media[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { const t = setTimeout(() => { setTerm(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true); setError(null);
    void listMedia(page, PAGE, fixed ?? filter, term).then((r) => {
      if (!live) return;
      setLoading(false);
      if (r.error) { setError(r.error.message); return; }
      setItems(r.data.items); setTotal(r.data.total);
    });
    return () => { live = false; };
  }, [open, page, term, filter, fixed]);

  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Choose from library" className="max-w-3xl">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-zinc-400" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search alt text, file name or URL" aria-label="Search media"
              className="h-9 w-full rounded-lg border border-zinc-300 pl-8 pr-3 text-sm focus:border-primary focus:outline-none" />
          </label>
          {!fixed && (
            <select value={filter ?? ""} onChange={(e) => { setFilter((e.target.value as MediaKind) || undefined); setPage(1); }} aria-label="Filter by type"
              className="h-9 rounded-lg border border-zinc-300 px-2 text-sm">
              <option value="">All</option><option value="IMAGE">Images</option><option value="VIDEO">Videos</option>
            </select>
          )}
        </div>

        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <div className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4", loading && "opacity-60")} aria-busy={loading}>
          {items.map((m) => <Thumb key={m.id} item={m} onPick={(x) => { onPick(x); onOpenChange(false); }} />)}
        </div>
        {!loading && !error && items.length === 0 && <p className="py-8 text-center text-sm text-zinc-500">{term ? "No media matches your search." : "No media in the library yet."}</p>}
        {loading && <div className="flex justify-center py-2"><Loader2 className="h-5 w-5 animate-spin text-zinc-400" aria-label="Loading" /></div>}

        <div className="flex items-center justify-between text-xs text-zinc-500">
          <span>{total} item{total === 1 ? "" : "s"}</span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded border border-zinc-300 px-2 py-1 disabled:opacity-40">Prev</button>
            <span>Page {page} / {pages}</span>
            <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="rounded border border-zinc-300 px-2 py-1 disabled:opacity-40">Next</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
