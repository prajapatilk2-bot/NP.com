"use client";

import { Monitor, Smartphone, Tablet } from "lucide-react";
import { useState } from "react";

type Viewport = "desktop" | "tablet" | "mobile";

const VIEWPORTS: { id: Viewport; label: string; Icon: typeof Monitor; width: number }[] = [
  { id: "desktop", label: "Desktop", Icon: Monitor, width: 1280 },
  { id: "tablet", label: "Tablet", Icon: Tablet, width: 768 },
  { id: "mobile", label: "Mobile", Icon: Smartphone, width: 390 },
];

interface Props {
  productSlug?: string;
  anchorSlug?: string;
}

export function PreviewPane({ productSlug, anchorSlug }: Props) {
  const [viewport, setViewport] = useState<Viewport>("desktop");
  const storefront = (process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "").replace(/\/$/, "");
  const current = VIEWPORTS.find((v) => v.id === viewport)!;

  if (!productSlug || !storefront) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border-2 border-dashed border-zinc-200 text-sm text-zinc-400">
        {!storefront ? "Set NEXT_PUBLIC_STOREFRONT_URL to enable preview." : "Save the product first to enable preview."}
      </div>
    );
  }

  const url = `${storefront}/products/${productSlug}${anchorSlug ? `#${anchorSlug}` : ""}`;

  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50 overflow-hidden">
      {/* Toolbar */}
      <div className="flex items-center gap-1 border-b border-zinc-200 bg-white px-3 py-2">
        {VIEWPORTS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            title={label}
            onClick={() => setViewport(id)}
            className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
              viewport === id ? "bg-primary/10 text-primary" : "text-zinc-500 hover:bg-zinc-100"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
        <span className="ml-auto text-xs text-zinc-400">{current.width}px</span>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-2 rounded-lg bg-zinc-100 px-2 py-1 text-xs text-zinc-600 hover:bg-zinc-200"
        >
          Open ↗
        </a>
      </div>

      {/* iframe container */}
      <div className="overflow-auto bg-zinc-100 p-4" style={{ minHeight: 480 }}>
        <div
          className="mx-auto overflow-hidden rounded-xl border border-zinc-300 bg-white shadow-sm transition-all duration-300"
          style={{ width: current.width, maxWidth: "100%" }}
        >
          <iframe
            src={url}
            title="Storefront preview"
            className="w-full border-0"
            style={{ height: 640, transform: `scale(1)`, transformOrigin: "top left" }}
            loading="lazy"
          />
        </div>
      </div>
    </div>
  );
}
