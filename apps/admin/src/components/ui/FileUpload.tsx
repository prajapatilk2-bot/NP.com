"use client";

import { FileVideo, ImageOff, Loader2, UploadCloud, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ICO_TYPES, IMAGE_TYPES, VIDEO_TYPES, uploadFile, validateFile, type UploadedFile, type UploadFolder } from "@/lib/api/uploads";
import { cn } from "@/lib/cn";

interface Props {
  value: string;
  onChange: (url: string) => void;
  /** Called with the full Cloudinary result after a successful upload (publicId, dimensions, etc.). */
  onResult?: (result: UploadedFile) => void;
  folder: UploadFolder;
  /** "image" (default) or "video". */
  kind?: "image" | "video";
  label?: string;
  error?: string;
  /** Placeholder for the "Advanced: paste URL" fallback input. */
  urlPlaceholder?: string;
  className?: string;
  /** Per-field size limit in bytes (default 10 MB images / 50 MB videos). */
  maxBytes?: number;
  /** Helper text under the drop zone, e.g. "1200×630 px · PNG/JPG · up to 2 MB". */
  hint?: string;
  /** Also accept .ico files. */
  allowIco?: boolean;
}

const fileName = (u: string) => { try { return decodeURIComponent(new URL(u).pathname.split("/").pop() || u); } catch { return u; } };

/** Click-or-drop uploader → POST /admin/uploads/:folder → stores the returned Cloudinary URL. The URL text input stays as a collapsed fallback. */
export function FileUpload({ value, onChange, onResult, folder, kind = "image", label, error, urlPlaceholder = "https://…", className, maxBytes, hint: hintText, allowIco }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false), [pct, setPct] = useState(0), [msg, setMsg] = useState<string | null>(null), [drag, setDrag] = useState(false), [broken, setBroken] = useState(false);
  const extraTypes = allowIco ? ICO_TYPES : undefined;
  const accept = [...(kind === "image" ? IMAGE_TYPES : VIDEO_TYPES), ...(extraTypes ?? [])].join(",");
  const hint = hintText ?? (kind === "image" ? "JPG, PNG, WebP · up to 10 MB" : "MP4, WebM · up to 50 MB");

  async function handle(file: File | undefined) {
    if (!file || busy) return;
    const bad = validateFile(file, kind, { maxBytes, extraTypes });
    if (bad) { setMsg(bad); return; }
    setMsg(null); setBusy(true); setPct(0);
    const r = await uploadFile(folder, file, setPct);
    setBusy(false);
    if (r.error) { setMsg(r.error.message); return; } // keep the previous value on error
    setBroken(false); onChange(r.data.url); onResult?.(r.data);
  }

  const shownError = msg ?? error;
  return (
    <div className={cn("space-y-2", className)}>
      {label && <p className="text-sm font-medium text-zinc-700">{label}</p>}
      <div className="flex items-start gap-3">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-300">
          {value && kind === "image" && !broken
            ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={value} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} />
            : kind === "video" ? <FileVideo className="h-6 w-6" aria-hidden /> : <ImageOff className="h-6 w-6" aria-hidden />}
        </div>
        <div className="min-w-0 flex-1">
          <div
            role="button" tabIndex={0} aria-label={`${label ?? "File"}: click to upload or drag and drop`} aria-busy={busy}
            onClick={() => input.current?.click()} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.current?.click(); } }}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); void handle(e.dataTransfer.files?.[0]); }}
            className={cn("flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-3 py-3 text-center text-sm transition-colors", drag ? "border-primary bg-primary/5" : "border-zinc-300 hover:border-zinc-400", busy && "pointer-events-none opacity-70")}
          >
            {busy ? (
              <div className="flex w-full flex-col items-center gap-1.5" role="status">
                <span className="flex items-center gap-2 text-zinc-600"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Uploading… {pct}%</span>
                <div className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-zinc-200"><div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} /></div>
              </div>
            ) : (
              <>
                <UploadCloud className="mb-1 h-5 w-5 text-zinc-400" aria-hidden />
                <span className="text-zinc-700"><span className="font-medium text-primary">Click to upload</span> or drag and drop</span>
                <span className="text-xs text-zinc-500">{hint}</span>
              </>
            )}
          </div>
          <input ref={input} id={id} type="file" accept={accept} className="sr-only" tabIndex={-1} onChange={(e) => { void handle(e.target.files?.[0]); e.target.value = ""; }} />
          {value && (
            <p className="mt-1.5 flex items-center gap-1 text-xs text-zinc-500">
              <span className="truncate" title={value}>{kind === "video" ? fileName(value) : "Current image set"}</span>
              <button type="button" className="shrink-0 rounded p-0.5 text-zinc-400 hover:text-error" aria-label="Remove file" onClick={() => { setMsg(null); onChange(""); }}><X className="h-3.5 w-3.5" aria-hidden /></button>
            </p>
          )}
        </div>
      </div>
      {shownError && <p role="alert" className="text-xs text-error">{shownError}</p>}
      <details className="text-xs text-zinc-500">
        <summary className="cursor-pointer select-none hover:text-zinc-700">Advanced: paste URL</summary>
        <input aria-label={`${label ?? "File"} URL`} type="url" value={value} placeholder={urlPlaceholder} onChange={(e) => { setBroken(false); setMsg(null); onChange(e.target.value); }} className="mt-1.5 h-9 w-full rounded-lg border border-zinc-300 px-3 text-sm text-zinc-900" />
      </details>
    </div>
  );
}
