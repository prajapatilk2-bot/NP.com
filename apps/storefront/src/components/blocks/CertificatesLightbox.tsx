"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArtDirectedMedia, type MediaLike } from "@/components/media/ArtDirectedMedia";
import { responsiveCols } from "./gridCols";

export interface CertificateItem { name: string; description?: string; media: MediaLike }

/** Certificate thumbnails; tapping one opens a full-size view with prev/next, Esc to close and focus returned to the thumbnail. */
export function CertificatesLightbox({ items, columns }: { items: CertificateItem[]; columns: number }) {
  const [open, setOpen] = useState<number | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => { setOpen(null); opener.current?.focus(); }, []);
  const step = useCallback((d: number) => setOpen((i) => (i === null ? i : (i + d + items.length) % items.length)), [items.length]);

  useEffect(() => {
    if (open === null) return;
    closeBtn.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prevOverflow; };
  }, [open, close, step]);

  const current = open === null ? null : items[open];

  return (
    <>
      <div className={`grid gap-4 ${responsiveCols(columns)}`}>
        {items.map((item, i) => (
          <div key={i} className="flex flex-col items-center gap-2 text-center">
            <button
              type="button" aria-label={`View ${item.name} full size`} aria-haspopup="dialog"
              onClick={(e) => { opener.current = e.currentTarget; setOpen(i); }}
              className="rounded-lg border border-zinc-200 p-1 transition-shadow hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <ArtDirectedMedia desktop={item.media} alt={item.name} sizes="64px" fit="contain" className="h-16 w-16" />
            </button>
            <p className="text-xs font-medium text-zinc-700">{item.name}</p>
            {item.description && <p className="text-xs text-zinc-500">{item.description}</p>}
          </div>
        ))}
      </div>

      {current && (
        <div role="dialog" aria-modal="true" aria-label={current.name} className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4" onClick={close}>
          <div className="relative flex max-h-full w-full max-w-3xl flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <button ref={closeBtn} type="button" onClick={close} aria-label="Close"
              className="absolute right-0 top-0 z-10 rounded-full bg-white/90 p-2 text-zinc-800 shadow hover:bg-white"><X className="h-5 w-5" aria-hidden /></button>
            <div className="flex max-h-[75vh] w-full items-center justify-center overflow-hidden rounded-xl bg-white p-2">
              {/* Same asset, shown large: sizes lets the browser pick a big variant. */}
              <ArtDirectedMedia desktop={current.media} alt={current.name} sizes="(min-width: 768px) 768px, 100vw" fit="contain" loading="eager" className="max-h-[72vh] w-full" imgClassName="max-h-[72vh]" />
            </div>
            <p className="text-center text-sm font-medium text-white">{current.name}{current.description ? ` — ${current.description}` : ""}</p>
            {items.length > 1 && (
              <>
                <button type="button" onClick={() => step(-1)} aria-label="Previous certificate" className="absolute left-0 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-zinc-800 shadow hover:bg-white sm:-left-12"><ChevronLeft className="h-5 w-5" aria-hidden /></button>
                <button type="button" onClick={() => step(1)} aria-label="Next certificate" className="absolute right-0 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-zinc-800 shadow hover:bg-white sm:-right-12"><ChevronRight className="h-5 w-5" aria-hidden /></button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
