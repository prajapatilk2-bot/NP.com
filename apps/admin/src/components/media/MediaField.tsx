"use client";

import { ChevronDown, ChevronUp, FileVideo, ImageOff, Library, Link2, Loader2, UploadCloud, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { getMedia, uploadMedia, linkMedia, type Media } from "@/lib/api/media";
import { cn } from "@/lib/cn";
import { MediaLibraryPicker } from "./MediaLibraryPicker";
import { MediaMetaEditor } from "./MediaMetaEditor";

export interface MediaValue {
  mediaId?: string;
  externalUrl?: string;
  /** Resolved from server after pick */
  media?: Media;
}

interface Props {
  value: MediaValue;
  onChange: (v: MediaValue) => void;
  kind?: "image" | "video" | "any";
  label?: string;
  error?: string;
  hint?: string;
  className?: string;
}

const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/avif,image/gif,image/svg+xml";
const VIDEO_ACCEPT = "video/mp4,video/webm";
const MAX_IMAGE = 10 * 1024 * 1024;
const MAX_VIDEO = 100 * 1024 * 1024;

function previewUrl(v: MediaValue): string {
  return v.media?.url ?? v.externalUrl ?? "";
}

/** Universal media field: Upload tab + Link tab. Stores { mediaId } or { externalUrl }. */
export function MediaField({ value, onChange, kind = "image", label, error, hint, className }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<"upload" | "library" | "link">("upload");
  const [libOpen, setLibOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [broken, setBroken] = useState(false);
  const [resolved, setResolved] = useState<Media | null>(null);

  // A saved value carries only { mediaId }; load the record once so the preview shows what is stored.
  useEffect(() => {
    if (!value.mediaId || value.media) { setResolved(null); return; }
    let live = true;
    void getMedia(value.mediaId).then((r) => { if (live && !r.error) setResolved(r.data); });
    return () => { live = false; };
  }, [value.mediaId, value.media]);
  const shown: MediaValue = value.media || !resolved ? value : { ...value, media: resolved };

  const accept = kind === "video" ? VIDEO_ACCEPT : kind === "any" ? IMAGE_ACCEPT + "," + VIDEO_ACCEPT : IMAGE_ACCEPT;
  const maxBytes = kind === "video" ? MAX_VIDEO : MAX_IMAGE;
  const defaultHint = hint ?? (kind === "video" ? "MP4, WebM · up to 100 MB" : "JPG, PNG, WebP · up to 10 MB");

  const preview = previewUrl(shown);
  const isVideo = shown.media?.kind === "VIDEO" || preview.match(/\.(mp4|webm)(\?|$)/i);

  async function handleFile(file: File | undefined) {
    if (!file || busy) return;
    if (file.size > maxBytes) { setMsg(`File is too large (max ${maxBytes / 1024 / 1024} MB)`); return; }
    setMsg(null); setBusy(true); setPct(0);
    const r = await uploadMedia(file, setPct);
    setBusy(false);
    if (r.error) { setMsg(r.error.message); return; }
    setBroken(false);
    onChange({ mediaId: r.data.id, media: r.data });
  }

  async function handleLink() {
    if (!linkUrl || busy) return;
    setMsg(null); setBusy(true);
    const r = await linkMedia(linkUrl);
    setBusy(false);
    if (r.error) { setMsg(r.error.message); return; }
    setBroken(false);
    setLinkUrl("");
    onChange({ mediaId: r.data.id, media: r.data });
  }

  function clear() { setMsg(null); setBroken(false); onChange({}); }

  const shownError = msg ?? error;
  return (
    <div className={cn("space-y-2", className)}>
      {label && <p className="text-sm font-medium text-zinc-700">{label}</p>}

      {/* Preview */}
      {preview && (
        <div className="relative inline-flex h-24 w-24 overflow-hidden rounded-lg border border-zinc-200">
          {isVideo
            ? <FileVideo className="m-auto h-8 w-8 text-zinc-400" aria-hidden />
            : broken
              ? <ImageOff className="m-auto h-8 w-8 text-zinc-300" aria-hidden />
              /* eslint-disable-next-line @next/next/no-img-element */
              : <img src={preview} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} />}
          <button type="button" onClick={clear} aria-label="Remove media"
            className="absolute right-0.5 top-0.5 rounded bg-black/50 p-0.5 text-white hover:bg-black/70">
            <X className="h-3 w-3" aria-hidden />
          </button>
        </div>
      )}

      {/* Tabs */}
      <div role="tablist" className="flex gap-1 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
        {(["upload", "library", "link"] as const).map((t) => (
          <button key={t} role="tab" type="button" aria-selected={tab === t}
            onClick={() => { setTab(t); if (t === "library") setLibOpen(true); }}
            className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 font-medium transition-colors",
              tab === t ? "bg-white shadow-sm text-zinc-900" : "text-zinc-500 hover:text-zinc-700")}>
            {t === "upload" ? <><UploadCloud className="h-3.5 w-3.5" aria-hidden /> Upload</> : t === "library" ? <><Library className="h-3.5 w-3.5" aria-hidden /> Library</> : <><Link2 className="h-3.5 w-3.5" aria-hidden /> Link</>}
          </button>
        ))}
      </div>

      {tab === "upload" && (
        <div
          role="button" tabIndex={0} aria-label={`${label ?? "Media"}: click or drag to upload`} aria-busy={busy}
          onClick={() => input.current?.click()}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); void handleFile(e.dataTransfer.files?.[0]); }}
          className={cn("flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-3 py-4 text-center text-sm transition-colors",
            drag ? "border-primary bg-primary/5" : "border-zinc-300 hover:border-zinc-400",
            busy && "pointer-events-none opacity-70")}>
          {busy ? (
            <div className="flex w-full flex-col items-center gap-1.5" role="status">
              <span className="flex items-center gap-2 text-zinc-600"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Uploading… {pct}%</span>
              <div className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-zinc-200">
                <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
              </div>
            </div>
          ) : (
            <>
              <UploadCloud className="mb-1 h-5 w-5 text-zinc-400" aria-hidden />
              <span className="text-zinc-700"><span className="font-medium text-primary">Click to upload</span> or drag and drop</span>
              <span className="text-xs text-zinc-500">{defaultHint}</span>
            </>
          )}
        </div>
      )}

      {tab === "library" && (
        <button type="button" onClick={() => setLibOpen(true)}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
          <Library className="h-4 w-4" aria-hidden /> Choose from library…
        </button>
      )}
      <MediaLibraryPicker open={libOpen} onOpenChange={setLibOpen} kind={kind}
        onPick={(m) => { setBroken(false); onChange({ mediaId: m.id, media: m }); }} />

      {shown.media && (
        <div>
          <button type="button" onClick={() => setDetails((d) => !d)} aria-expanded={details}
            className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            {details ? <ChevronUp className="h-3.5 w-3.5" aria-hidden /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden />}
            {shown.media.kind === "VIDEO" ? "Alt text, poster & playback" : "Alt text & focal point"}
          </button>
          {details && (
            <div className="mt-2">
              <MediaMetaEditor media={shown.media} onSaved={(m) => { setResolved(m); onChange({ mediaId: m.id, media: m }); }} />
            </div>
          )}
        </div>
      )}

      {tab === "link" && (
        <div className="space-y-2">
          <input
            id={`${id}-url`} type="url" value={linkUrl} placeholder="https://example.com/image.jpg"
            onChange={(e) => setLinkUrl(e.target.value)}
            className="h-9 w-full rounded-lg border border-zinc-300 px-3 text-sm text-zinc-900 focus:border-primary focus:outline-none"
          />
          <button type="button" disabled={!linkUrl || busy} onClick={() => void handleLink()}
            className="flex h-8 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-medium text-white disabled:opacity-50">
            {busy ? <><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Linking…</> : "Add link"}
          </button>
        </div>
      )}

      <input ref={input} type="file" accept={accept} className="sr-only" tabIndex={-1}
        onChange={(e) => { void handleFile(e.target.files?.[0]); e.target.value = ""; }} />

      {shownError && <p role="alert" className="text-xs text-error">{shownError}</p>}
    </div>
  );
}
