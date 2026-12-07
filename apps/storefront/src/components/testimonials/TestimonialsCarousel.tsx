"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, Play, Quote, Star } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/cn";
import { getHomepageTestimonials, getTestimonialSummary, type Testimonial, type TestimonialSummary } from "@/lib/api/testimonials";
import { parseVideoUrl } from "@/lib/video";

const AUTO_MS = 5000;
const SNIPPET = 200;

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join("") || "?";

function Stars({ value }: { value: number }) {
  return (
    <div className="flex" role="img" aria-label={`Rated ${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn("h-4 w-4", n <= value ? "fill-warning text-warning" : "text-zinc-300")} aria-hidden />)}
    </div>
  );
}

function Avatar({ t }: { t: Testimonial }) {
  return t.customerAvatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- arbitrary admin-supplied host; next/image would need every host allow-listed
    <img src={t.customerAvatarUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-10 w-10 shrink-0 rounded-full object-cover" />
  ) : (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary" aria-hidden>{initials(t.customerName)}</span>
  );
}

function Badges({ t }: { t: Testimonial }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {t.source === "PRODUCT_REVIEW" && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">🟢 Verified Purchase</span>}
      {t.source === "GOOGLE" && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">⭐ Google Review</span>}
      {t.product && (
        <Link href={`/products/${t.product.slug}`} className="max-w-full truncate rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600 hover:bg-zinc-200">📦 {t.product.name}</Link>
      )}
    </div>
  );
}

function Who({ t }: { t: Testimonial }) {
  return (
    <div className="flex items-center gap-3">
      <Avatar t={t} />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-secondary">{t.customerName}</p>
        {t.customerHandle && <p className="truncate text-xs text-zinc-500">{t.customerHandle}</p>}
        {t.customerLocation && <p className="truncate text-[11px] text-zinc-400">{t.customerLocation}</p>}
      </div>
    </div>
  );
}

function WrittenCard({ t }: { t: Testimonial }) {
  const [open, setOpen] = useState(false);
  const body = t.body ?? "";
  const long = body.length > SNIPPET;
  return (
    <>
      <Quote className="h-8 w-8 text-primary/30" aria-hidden />
      <Stars value={t.rating} />
      {t.title && <p className="font-semibold text-secondary">{t.title}</p>}
      <p className="flex-1 text-sm leading-relaxed text-zinc-600">
        {open || !long ? body : `${body.slice(0, SNIPPET).trimEnd()}…`}
        {long && <button type="button" onClick={() => setOpen((v) => !v)} className="ml-1 font-semibold text-primary hover:underline">{open ? "Show less" : "Read more"}</button>}
      </p>
    </>
  );
}

function ImageCard({ t, onOpen }: { t: Testimonial; onOpen: () => void }) {
  const imgs = t.imageUrls.slice(0, 4);
  return (
    <>
      <button type="button" onClick={onOpen} aria-label={`View photos from ${t.customerName}`} className={cn("grid gap-1 overflow-hidden rounded-xl", imgs.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
        {imgs.map((u, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={u + i} src={u} alt="" loading="lazy" referrerPolicy="no-referrer" className={cn("w-full object-cover", imgs.length === 1 ? "aspect-[4/3]" : "aspect-square")} />
        ))}
      </button>
      <Stars value={t.rating} />
      {t.body && <p className="line-clamp-3 flex-1 text-sm text-zinc-600">{t.body}</p>}
    </>
  );
}

function VideoCard({ t, onOpen }: { t: Testimonial; onOpen: () => void }) {
  return (
    <>
      <button type="button" onClick={onOpen} aria-label={`Play video from ${t.customerName}`} className="group relative block aspect-video overflow-hidden rounded-xl bg-secondary" data-testid="video-thumb">
        {t.videoThumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={t.videoThumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
        )}
        <span className="absolute inset-0 flex items-center justify-center bg-black/20 transition-colors group-hover:bg-black/40">
          <span data-testid="play-overlay" className="flex h-14 w-14 items-center justify-center rounded-full bg-white/90 text-primary shadow-lg transition-transform group-hover:scale-110"><Play className="ml-1 h-6 w-6 fill-current" aria-hidden /></span>
        </span>
      </button>
      <Stars value={t.rating} />
      {t.title && <p className="line-clamp-2 flex-1 text-sm font-semibold text-secondary">{t.title}</p>}
      <button type="button" onClick={onOpen} className="self-start text-sm font-semibold text-primary hover:underline">▶ Watch</button>
    </>
  );
}

function VideoPlayer({ url }: { url: string }) {
  const v = parseVideoUrl(url);
  const allow = "accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture";
  if (v.provider === "youtube" && v.id) return <iframe title="Customer video" className="aspect-video w-full rounded-lg" src={`https://www.youtube.com/embed/${v.id}?autoplay=1&rel=0`} allow={allow} allowFullScreen />;
  if (v.provider === "vimeo" && v.id) return <iframe title="Customer video" className="aspect-video w-full rounded-lg" src={`https://player.vimeo.com/video/${v.id}?autoplay=1`} allow={allow} allowFullScreen />;
  return <video src={url} controls autoPlay playsInline className="aspect-video w-full rounded-lg bg-black" />;
}

function usePerView() {
  const [n, setN] = useState(1);
  useEffect(() => {
    const calc = () => setN(window.innerWidth >= 1024 ? 3 : window.innerWidth >= 768 ? 2 : 1);
    calc(); window.addEventListener("resize", calc);
    return () => window.removeEventListener("resize", calc);
  }, []);
  return n;
}

/** Mixed carousel (written / image / video). Fetched client-side so it never blocks SSR; renders nothing when there is nothing featured. */
export function TestimonialsCarousel() {
  const [items, setItems] = useState<Testimonial[] | null>(null);
  const [summary, setSummary] = useState<TestimonialSummary | null>(null);
  const [start, setStart] = useState(0);
  const [paused, setPaused] = useState(false);
  const [modal, setModal] = useState<Testimonial | null>(null);
  const perView = usePerView();
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    void Promise.all([getHomepageTestimonials(ctl.signal), getTestimonialSummary(ctl.signal)]).then(([list, s]) => {
      if (ctl.signal.aborted) return;
      setItems(list); setSummary(s);
    });
    return () => ctl.abort();
  }, []);

  const n = items?.length ?? 0;
  const visible = Math.min(perView, n);
  const go = useCallback((d: number) => setStart((s) => (n ? (s + d + n) % n : 0)), [n]);

  useEffect(() => {
    if (n <= visible || paused || modal) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => go(1), AUTO_MS);
    return () => clearInterval(id);
  }, [n, visible, paused, modal, go]);

  const shown = useMemo(() => (items ? Array.from({ length: visible }, (_, k) => items[(start + k) % n]!) : []), [items, start, visible, n]);

  if (!items || n === 0) return null;

  return (
    <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6" aria-labelledby="testimonials-h" data-testid="testimonials-section"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-2">
        <h2 id="testimonials-h" className="font-display text-2xl font-bold text-secondary">What Our Customers Say</h2>
        {summary && summary.average > 0 && <p className="text-sm font-semibold text-primary" data-testid="testimonials-avg">★ {summary.average.toFixed(1)} · {summary.total} {summary.total === 1 ? "review" : "reviews"}</p>}
      </div>
      <div className="relative" onTouchStart={(e) => { touchX.current = e.touches[0]?.clientX ?? null; }}
        onTouchEnd={(e) => { const x = e.changedTouches[0]?.clientX; if (touchX.current != null && x != null && Math.abs(x - touchX.current) > 40) go(x < touchX.current ? 1 : -1); touchX.current = null; }}>
        <ul className={cn("grid gap-4", visible === 1 ? "grid-cols-1" : visible === 2 ? "grid-cols-2" : "grid-cols-3")} aria-live={paused ? "polite" : "off"}>
          {shown.map((t) => (
            <li key={`${t.id}-${start}`} className="animate-in fade-in" data-testid={`testimonial-${t.type.toLowerCase()}`}>
              <article className="card flex h-full min-h-[18rem] flex-col gap-3 p-5 shadow-sm">
                {t.type === "VIDEO" && t.videoUrl ? <VideoCard t={t} onOpen={() => setModal(t)} />
                  : (t.type === "IMAGE" || t.type === "MIXED") && t.imageUrls.length > 0 ? <ImageCard t={t} onOpen={() => setModal(t)} />
                  : <WrittenCard t={t} />}
                <Badges t={t} />
                <Who t={t} />
              </article>
            </li>
          ))}
        </ul>
        {n > visible && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Previous testimonials" className="absolute -left-3 top-1/2 hidden -translate-y-1/2 rounded-full bg-white p-2 shadow-md hover:bg-zinc-50 md:block"><ChevronLeft className="h-5 w-5" aria-hidden /></button>
            <button type="button" onClick={() => go(1)} aria-label="Next testimonials" className="absolute -right-3 top-1/2 hidden -translate-y-1/2 rounded-full bg-white p-2 shadow-md hover:bg-zinc-50 md:block"><ChevronRight className="h-5 w-5" aria-hidden /></button>
          </>
        )}
      </div>
      {n > visible && (
        <div className="mt-5 flex justify-center gap-1.5" role="group" aria-label="Choose testimonial">
          {items.map((t, i) => <button key={t.id} type="button" onClick={() => setStart(i)} aria-label={`Show testimonial ${i + 1}`} aria-current={i === start} className={cn("h-2 rounded-full transition-all", i === start ? "w-5 bg-primary" : "w-2 bg-zinc-300 hover:bg-zinc-400")} />)}
        </div>
      )}
      <Modal open={!!modal} onOpenChange={(o) => { if (!o) setModal(null); }} title={modal ? `${modal.customerName}${modal.type === "VIDEO" ? " — video" : ""}` : ""} className="max-w-3xl">
        {modal?.type === "VIDEO" && modal.videoUrl ? <VideoPlayer url={modal.videoUrl} /> : modal && (
          <div className="space-y-3">
            {modal.imageUrls.map((u, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={u + i} src={u} alt={`Photo ${i + 1} from ${modal.customerName}`} referrerPolicy="no-referrer" className="max-h-[70vh] w-full rounded-lg object-contain" />
            ))}
            {modal.body && <p className="text-sm text-zinc-600">{modal.body}</p>}
          </div>
        )}
      </Modal>
    </section>
  );
}
