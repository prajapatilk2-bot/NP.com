"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { SafeImage } from "@/components/ui/SafeImage";
import { useCart } from "@/context/CartContext";
import { useRecoSettings } from "@/context/RecoSettingsContext";
import { getRecommendations, SETTING_FOR, trackRecoClick, type RecoContext, type RecoProduct } from "@/lib/api/recommendations";
import { formatINR } from "@/lib/format";

interface Props {
  title: string;
  /** API path, e.g. "/recommendations/trending". */
  endpoint: string;
  sourceContext: RecoContext;
  /** Cart product ids (sent as ?productIds=). The list is re-fetched when they change. */
  productIds?: string[];
  /** Shown only when there is nothing to recommend (e.g. before the first compute). */
  fallback?: ReactNode;
}

/** Horizontal scroll on mobile, grid on desktop. Renders nothing when disabled in admin or when there is nothing to show. */
export function ProductRecommendations({ title, endpoint, sourceContext, productIds, fallback }: Props) {
  const settings = useRecoSettings();
  const { addItem } = useCart();
  const enabled = settings ? settings[SETTING_FOR[sourceContext]] !== false : null; // null = still loading
  const [items, setItems] = useState<RecoProduct[] | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const idsKey = productIds ? [...productIds].sort().join(",") : "";
  const path = productIds ? `${endpoint}?productIds=${encodeURIComponent(idsKey)}` : endpoint;

  useEffect(() => {
    if (enabled !== true || (productIds && productIds.length === 0)) { setItems(enabled === false ? [] : null); return; }
    const ctl = new AbortController();
    void getRecommendations(path, ctl.signal).then((r) => { if (!ctl.signal.aborted) setItems(r); });
    return () => ctl.abort();
  }, [enabled, path]); // eslint-disable-line react-hooks/exhaustive-deps

  if (enabled === false) return null;
  if (items && items.length === 0) return fallback ? <>{fallback}</> : null;
  const loading = items === null;
  if (productIds && productIds.length === 0) return null;

  return (
    <section className="mx-auto min-h-[22rem] max-w-7xl px-4 py-8 sm:px-6" aria-labelledby={`reco-${sourceContext}-${title.replace(/\W+/g, "-")}`} data-testid="product-recommendations">
      <h2 id={`reco-${sourceContext}-${title.replace(/\W+/g, "-")}`} className="mb-5 font-display text-2xl font-bold text-secondary">{title}</h2>
      <ul className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0 md:grid md:grid-cols-4 md:overflow-visible lg:grid-cols-5">
        {loading ? Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="w-44 shrink-0 md:w-auto" aria-hidden><div className="card overflow-hidden"><div className="aspect-square animate-pulse bg-zinc-100" /><div className="space-y-2 p-3"><div className="h-4 w-3/4 animate-pulse rounded bg-zinc-100" /><div className="h-4 w-1/3 animate-pulse rounded bg-zinc-100" /></div></div></li>
        )) : items.map((p) => (
          <li key={p.id} className="w-44 shrink-0 snap-start md:w-auto">
            <article className="card flex h-full flex-col overflow-hidden transition-shadow hover:shadow-md">
              <Link href={`/products/${p.slug}`} onClick={() => trackRecoClick(p.id, p.algorithm, sourceContext)} className="block" aria-label={p.name}>
                <div className="relative aspect-square bg-zinc-50"><SafeImage src={p.image?.url} alt={p.image?.altText ?? p.name} fill sizes="(min-width: 1024px) 20vw, (min-width: 768px) 25vw, 176px" className="object-cover" /></div>
              </Link>
              <div className="flex flex-1 flex-col gap-2 p-3">
                <Link href={`/products/${p.slug}`} onClick={() => trackRecoClick(p.id, p.algorithm, sourceContext)} className="line-clamp-2 text-sm font-semibold text-secondary hover:text-primary">{p.name}</Link>
                <p className="text-sm font-bold text-secondary">{p.price !== null ? formatINR(p.price) : ""}{p.comparePrice && Number(p.comparePrice) > Number(p.price) && <span className="ml-2 text-xs font-normal text-zinc-400 line-through">{formatINR(p.comparePrice)}</span>}</p>
                {p.variantId && (
                  <Button size="sm" variant="outline" className="mt-auto" loading={adding === p.id} disabled={adding === p.id}
                    onClick={async () => { setAdding(p.id); await addItem(p.variantId!, 1, { productId: p.id, openDrawer: true }); setAdding(null); }}>Add to Cart</Button>
                )}
              </div>
            </article>
          </li>
        ))}
      </ul>
    </section>
  );
}
