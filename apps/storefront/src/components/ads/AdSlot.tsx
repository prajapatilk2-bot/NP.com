"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getServingAds, trackAd, type ServedAd } from "@/lib/api/marketing";
import { cn } from "@/lib/cn";

const SEEN_KEY = "np_seen_ads"; // { [adId]: { n: timesShown, max: maxPerSession } }
const DISMISSED_KEY = "np_dismissed_ads"; // string[]
type Seen = Record<string, { n: number; max: number }>;

const read = <T,>(key: string, fallback: T): T => { try { const v = window.sessionStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; } };
const write = (key: string, value: unknown) => { try { window.sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ } };
const safeUrl = (u: string) => (/^(https?:\/\/|\/)/i.test(u) ? u : "/");

/**
 * Sleeping Ads slot. Entirely client-side: it never blocks or delays page render, shows nothing until (and unless) the API returns a
 * matching ad, and never leaves an empty container behind. Failures are swallowed.
 */
export function AdSlot({ placement, categoryIds, maxAds, cartValue, mode = "all", className }: { placement: string; categoryIds?: string[]; maxAds?: number; cartValue?: number; /** "inline" = banners only, "popup" = pop-ups only */ mode?: "all" | "inline" | "popup"; className?: string }) {
  const [ads, setAds] = useState<ServedAd[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [popupOpen, setPopupOpen] = useState(false);
  const counted = useRef(new Set<string>());
  const catKey = categoryIds?.join(",") ?? "";

  const markShown = (ad: ServedAd) => {
    if (counted.current.has(ad.id)) return;
    counted.current.add(ad.id);
    const seen = read<Seen>(SEEN_KEY, {});
    seen[ad.id] = { n: (seen[ad.id]?.n ?? 0) + 1, max: ad.maxPerSession ?? 1 };
    write(SEEN_KEY, seen);
    void trackAd("impression", ad.id, placement).catch(() => undefined); // fire-and-forget
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const seen = read<Seen>(SEEN_KEY, {});
        const gone = read<string[]>(DISMISSED_KEY, []);
        setDismissed(gone);
        const exclude = [...new Set([...Object.entries(seen).filter(([, v]) => v.n >= v.max).map(([id]) => id), ...gone])];
        const r = await getServingAds({ placement, ...(catKey ? { categoryIds: catKey } : {}), ...(exclude.length ? { exclude: exclude.join(",") } : {}), ...(cartValue != null ? { cartValue } : {}), limit: 5 } as Parameters<typeof getServingAds>[0]);
        if (cancelled || r.error || !Array.isArray(r.data)) return;
        setAds(r.data);
      } catch { /* ads are optional */ }
    })();
    return () => { cancelled = true; };
  }, [placement, catKey, cartValue]);

  const popup = mode === "inline" ? undefined : ads.find((a) => a.adType === "POPUP" && !dismissed.includes(a.id));
  const inline = mode === "popup" ? [] : ads.filter((a) => a.adType !== "POPUP" && !dismissed.includes(a.id)).slice(0, maxAds ?? 3);

  // inline ads count as shown once rendered
  useEffect(() => { inline.forEach(markShown); }, [inline.map((a) => a.id).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  // popup timing: exit intent OR delay, auto-dismiss after 15s
  useEffect(() => {
    if (!popup) return;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    const show = () => { setPopupOpen(true); markShown(popup); closeTimer = setTimeout(() => setPopupOpen(false), 15_000); };
    if (popup.exitIntentOnly) {
      const onLeave = (e: MouseEvent) => { if (e.clientY <= 0) { document.removeEventListener("mouseleave", onLeave); show(); } };
      document.addEventListener("mouseleave", onLeave);
      return () => { document.removeEventListener("mouseleave", onLeave); clearTimeout(closeTimer); };
    }
    const t = setTimeout(show, Math.max(0, popup.showAfterSeconds) * 1000);
    return () => { clearTimeout(t); clearTimeout(closeTimer); };
  }, [popup?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const dismiss = (id: string) => {
    const next = [...new Set([...read<string[]>(DISMISSED_KEY, []), id])];
    write(DISMISSED_KEY, next);
    setDismissed(next);
    setPopupOpen(false);
  };
  const click = (id: string) => { void trackAd("click", id, placement).catch(() => undefined); };

  if (!inline.length && !popup) return null;
  return (
    <>
      {inline.length > 0 && (
        <div className={cn("space-y-3", className)} data-ad-slot={placement}>
          {inline.map((ad) => <AdCard key={ad.id} ad={ad} onClose={() => dismiss(ad.id)} onClick={() => click(ad.id)} />)}
        </div>
      )}
      {popup && (
        <Dialog.Root open={popupOpen} onOpenChange={(o) => { if (!o) dismiss(popup.id); }}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-[400px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl shadow-xl focus:outline-none">
              <Dialog.Title className="sr-only">{popup.headline}</Dialog.Title>
              <Dialog.Description className="sr-only">Promotion</Dialog.Description>
              <Dialog.Close aria-label="Close" className="absolute right-2 top-2 z-10 rounded-full bg-black/30 p-1 text-white hover:bg-black/50"><X className="h-4 w-4" /></Dialog.Close>
              <AdCard ad={popup} onClick={() => click(popup.id)} bare />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  );
}

function AdCard({ ad, onClose, onClick, bare }: { ad: ServedAd; onClose?: () => void; onClick: () => void; bare?: boolean }) {
  const bg = ad.backgroundColor && /^#[0-9a-f]{3,8}$/i.test(ad.backgroundColor) ? ad.backgroundColor : "#FF6B2C";
  return (
    <aside aria-label="Promotion" className={cn("relative overflow-hidden text-white", bare ? "rounded-b-2xl" : "rounded-2xl")} style={{ background: bg }}>
      {onClose && <button type="button" aria-label="Dismiss" onClick={onClose} className="absolute right-2 top-2 z-10 rounded-full bg-black/25 p-1 hover:bg-black/40"><X className="h-4 w-4" /></button>}
      {ad.imageUrl && /* eslint-disable-next-line @next/next/no-img-element */ <img src={ad.imageUrl} alt="" loading="lazy" className="h-36 w-full object-cover" />}
      <div className="space-y-1.5 p-5">
        {ad.badgeText && <span className="inline-block rounded bg-white/25 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide">{ad.badgeText}</span>}
        <p className="font-display text-xl font-extrabold">{ad.headline}</p>
        {ad.subtext && <p className="text-sm opacity-90">{ad.subtext}</p>}
        <Link href={safeUrl(ad.ctaUrl)} onClick={onClick} className="mt-2 inline-block rounded-lg bg-white px-5 py-2.5 text-sm font-bold text-secondary hover:bg-zinc-100">{ad.ctaText}</Link>
      </div>
    </aside>
  );
}
