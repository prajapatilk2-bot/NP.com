"use client";

import { Link2, Upload } from "lucide-react";
import { useCallback, useState } from "react";
import type { UploadedFile, UploadFolder } from "@/lib/api/uploads";
import { FileUpload } from "./FileUpload";
import { Input } from "./FormField";

export interface MediaValue {
  mediaId?: string;
  externalUrl?: string;
}

interface Props {
  value: MediaValue;
  onChange: (v: MediaValue) => void;
  label?: string;
  kind?: "image" | "video";
  folder?: UploadFolder;
  error?: string;
  hint?: string;
}

/**
 * Unified media picker: upload (stores mediaId + externalUrl) or paste URL (stores externalUrl only).
 * Both fields are set on upload so the storefront can use mediaId for responsive Cloudinary transforms.
 */
export function MediaField({ value, onChange, label, kind = "image", folder = "blocks", error, hint }: Props) {
  const [mode, setMode] = useState<"upload" | "url">(value.externalUrl && !value.mediaId ? "url" : "upload");

  const handleResult = useCallback(
    (r: UploadedFile) => onChange({ mediaId: r.publicId, externalUrl: r.url }),
    [onChange],
  );

  const previewUrl = value.externalUrl ?? "";

  if (mode === "url") {
    return (
      <div className="space-y-2">
        {label && <p className="text-sm font-medium text-zinc-700">{label}</p>}
        <div className="flex gap-2">
          <div className="flex-1">
            <Input
              placeholder="https://…"
              value={value.externalUrl ?? ""}
              onChange={(e) => onChange({ externalUrl: e.target.value || undefined, mediaId: undefined })}
              error={error}
            />
          </div>
          <button
            type="button"
            onClick={() => setMode("upload")}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-50"
          >
            <Upload className="h-3.5 w-3.5" /> Upload
          </button>
        </div>
        {hint && <p className="text-xs text-zinc-400">{hint}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        {label && <p className="text-sm font-medium text-zinc-700">{label}</p>}
        <button
          type="button"
          onClick={() => setMode("url")}
          className="flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-600"
        >
          <Link2 className="h-3 w-3" /> Paste URL instead
        </button>
      </div>
      <FileUpload
        value={previewUrl}
        onChange={(url) => onChange({ externalUrl: url || undefined, mediaId: undefined })}
        onResult={handleResult}
        folder={folder}
        kind={kind}
        error={error}
        hint={hint}
      />
    </div>
  );
}
