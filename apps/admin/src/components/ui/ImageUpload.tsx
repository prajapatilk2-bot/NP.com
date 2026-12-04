"use client";

import { ImageOff } from "lucide-react";
import { useState } from "react";
import { Input } from "./FormField";

/** Phase 1: no file upload — the admin pastes an image URL. TODO(Phase 2): real upload to object storage. */
export function ImageUpload({ value, onChange, label = "Image URL", error }: { value: string; onChange: (v: string) => void; label?: string; error?: string }) {
  const [broken, setBroken] = useState(false);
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
