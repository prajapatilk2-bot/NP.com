"use client";

import { Crosshair, Loader2, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import { Switch } from "@/components/ui/Switch";
import { updateMediaMeta, uploadMedia, type Media, type MediaPlayback } from "@/lib/api/media";

const DEFAULT_PLAYBACK: MediaPlayback = { autoplay: true, loop: true, muted: true };
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Click the image to choose the point that must stay visible when the storefront crops it (object-position). */
export function FocalPointPicker({ url, x, y, onChange }: { url: string; x: number; y: number; onChange: (x: number, y: number) => void }) {
  const box = useRef<HTMLDivElement>(null);

  function pick(clientX: number, clientY: number) {
    const r = box.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return;
    onChange(clamp01((clientX - r.left) / r.width), clamp01((clientY - r.top) / r.height));
  }

  function key(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 0.1 : 0.02;
    if (e.key === "ArrowLeft") onChange(clamp01(x - step), y);
    else if (e.key === "ArrowRight") onChange(clamp01(x + step), y);
    else if (e.key === "ArrowUp") onChange(x, clamp01(y - step));
    else if (e.key === "ArrowDown") onChange(x, clamp01(y + step));
    else return;
    e.preventDefault();
  }

  const crops: Array<[string, string]> = [["Desktop 16:9", "aspect-video"], ["Tablet 4:3", "aspect-[4/3]"], ["Mobile 4:5", "aspect-[4/5]"]];

  return (
    <div className="space-y-2">
      <div
        ref={box} role="slider" tabIndex={0} aria-label="Focal point: click the image or use arrow keys"
        aria-valuetext={`${pct(x)} across, ${pct(y)} down`} aria-valuenow={Math.round(x * 100)}
        onClick={(e) => pick(e.clientX, e.clientY)} onKeyDown={key}
        className="relative inline-block max-w-full cursor-crosshair overflow-hidden rounded-lg border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-primary"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="" className="block max-h-64 w-auto max-w-full select-none" draggable={false} />
        <span className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 text-white drop-shadow" style={{ left: pct(x), top: pct(y) }}>
          <Crosshair className="h-6 w-6" aria-hidden />
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {crops.map(([label, ratio]) => (
          <div key={label}>
            <div className={`overflow-hidden rounded border border-zinc-200 ${ratio}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" className="h-full w-full object-cover" style={{ objectPosition: `${x * 100}% ${y * 100}%` }} />
            </div>
            <p className="mt-0.5 text-center text-[10px] text-zinc-500">{label}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Edits the per-asset fields on a Media record: alt text, focal point (images), poster + playback defaults (videos). */
export function MediaMetaEditor({ media, onSaved }: { media: Media; onSaved: (m: Media) => void }) {
  const isVideo = media.kind === "VIDEO";
  const [alt, setAlt] = useState(media.alt ?? "");
  const [fx, setFx] = useState(media.focalX ?? 0.5);
  const [fy, setFy] = useState(media.focalY ?? 0.5);
  const [poster, setPoster] = useState(media.posterUrl ?? "");
  const [playback, setPlayback] = useState<MediaPlayback>(media.playback ?? DEFAULT_PLAYBACK);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  async function uploadPoster(f: File | undefined) {
    if (!f) return;
    setUploading(true); setMsg(null);
    const r = await uploadMedia(f);
    setUploading(false);
    if (r.error) { setMsg({ ok: false, text: r.error.message }); return; }
    setPoster(r.data.url);
  }

  async function save() {
    setBusy(true); setMsg(null);
    const r = await updateMediaMeta(media.id, {
      alt,
      ...(isVideo ? { posterUrl: poster, playback } : { focalX: fx, focalY: fy }),
    });
    setBusy(false);
    if (r.error) { setMsg({ ok: false, text: r.error.message }); return; }
    setMsg({ ok: true, text: "Saved" });
    onSaved(r.data);
  }

  return (
    <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm">
      <label className="block">
        <span className="mb-1 block font-medium text-zinc-700">Alt text</span>
        <input value={alt} maxLength={300} onChange={(e) => setAlt(e.target.value)} placeholder="Describe the image for screen readers and SEO"
          className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm focus:border-primary focus:outline-none" />
      </label>

      {!isVideo && (
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="font-medium text-zinc-700">Focal point <span className="font-normal text-zinc-500">({pct(fx)}, {pct(fy)})</span></span>
            <button type="button" onClick={() => { setFx(0.5); setFy(0.5); }} className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-800">
              <RotateCcw className="h-3 w-3" aria-hidden /> Center
            </button>
          </div>
          <FocalPointPicker url={media.url} x={fx} y={fy} onChange={(x, y) => { setFx(x); setFy(y); }} />
        </div>
      )}

      {isVideo && (
        <div className="space-y-3">
          <div>
            <span className="mb-1 block font-medium text-zinc-700">Poster image</span>
            <div className="flex items-center gap-2">
              {poster && /* eslint-disable-next-line @next/next/no-img-element */ <img src={poster} alt="" className="h-12 w-20 rounded border border-zinc-200 object-cover" />}
              <input value={poster} onChange={(e) => setPoster(e.target.value)} placeholder="https://… (or upload)" type="url"
                className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 text-sm focus:border-primary focus:outline-none" />
              <button type="button" onClick={() => file.current?.click()} disabled={uploading}
                className="flex h-9 items-center gap-1 rounded-lg border border-zinc-300 bg-white px-3 text-xs font-medium hover:bg-zinc-100 disabled:opacity-50">
                {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : "Upload"}
              </button>
              <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" tabIndex={-1}
                onChange={(e) => { void uploadPoster(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Switch label="Autoplay" checked={playback.autoplay} onCheckedChange={(v) => setPlayback({ ...playback, autoplay: v })} />
            <Switch label="Loop" checked={playback.loop} onCheckedChange={(v) => setPlayback({ ...playback, loop: v })} />
            <Switch label="Muted" checked={playback.muted} onCheckedChange={(v) => setPlayback({ ...playback, muted: v })} />
          </div>
          <p className="text-xs text-zinc-500">The storefront only plays while the video is on screen, pauses when scrolled away, and never autoplays for visitors who prefer reduced motion or have Data Saver on.</p>
        </div>
      )}

      <div className="flex items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={busy}
          className="flex h-8 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-medium text-white disabled:opacity-50">
          {busy ? <><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Saving…</> : "Save details"}
        </button>
        {msg && <span role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-xs text-green-700" : "text-xs text-error"}>{msg.text}</span>}
      </div>
    </div>
  );
}
