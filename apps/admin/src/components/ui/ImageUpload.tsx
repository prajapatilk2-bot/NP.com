"use client";

import { ImageOff } from "lucide-react";
import { useState } from "react";
import type { UploadFolder } from "@/lib/api/uploads";
import { FileUpload } from "./FileUpload";
import { Input } from "./FormField";

/** With `folder`: click/drag upload to Cloudinary (URL paste kept under "Advanced"). Without it: plain URL input (folders not supported by the upload API, e.g. categories/banners). */
export function ImageUpload({ value, onChange, label = "Image URL", error, folder, maxBytes, hint, allowIco }: { value: string; onChange: (v: string) => void; label?: string; error?: string; folder?: UploadFolder; maxBytes?: number; hint?: string; allowIco?: boolean }) {
  const [broken, setBroken] = useState(false);
  if (folder) return <FileUpload value={value} onChange={onChange} folder={folder} label={label === "Image URL" ? "Image" : label} error={error} maxBytes={maxBytes} hint={hint} allowIco={allowIco} />;
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-300">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {value && !broken ? <img src={value} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} /> : <ImageOff className="h-6 w-6" aria-hidden />}
      </div>
      <Input label={label} type="url" placeholder="https://…" value={value} error={error} onChange={(e) => { setBroken(false); onChange(e.target.value); }} />
    </div>
  );
}
