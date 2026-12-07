import { Play, Quote, Star } from "lucide-react";
import { cn } from "@/lib/cn";
import type { Testimonial } from "@/lib/api/testimonials";
import { parseVideoUrl, youtubeThumb } from "@/lib/video";

type P = Pick<Testimonial, "type" | "source" | "customerName" | "customerHandle" | "customerLocation" | "customerAvatarUrl" | "rating" | "title" | "body" | "imageUrls" | "videoUrl" | "videoThumbnailUrl"> & { productName?: string | null };

const Stars = ({ n }: { n: number }) => <span className="flex" aria-label={`${n} out of 5`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={cn("h-4 w-4", i <= n ? "fill-amber-400 text-amber-400" : "text-zinc-300")} aria-hidden />)}</span>;

/** Approximates the storefront card so admins can see what they're publishing. */
export function TestimonialPreview({ t }: { t: P }) {
  const v = t.videoUrl ? parseVideoUrl(t.videoUrl) : null;
  const thumb = t.videoThumbnailUrl || (v?.provider === "youtube" && v.id ? youtubeThumb(v.id) : null);
  const imgs = t.imageUrls.filter(Boolean).slice(0, 4);
  const initials = t.customerName.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join("") || "?";
  return (
    <article className="card flex flex-col gap-3 p-5 shadow-sm" aria-label="Homepage card preview">
      {t.type === "VIDEO" ? (
        <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-secondary">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {thumb && <img src={thumb} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />}
          <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-primary"><Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden /></span>
        </div>
      ) : (t.type === "IMAGE" || t.type === "MIXED") && imgs.length > 0 ? (
        <div className={cn("grid gap-1 overflow-hidden rounded-xl", imgs.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {imgs.map((u, i) => <img key={u + i} src={u} alt="" referrerPolicy="no-referrer" className={cn("w-full object-cover", imgs.length === 1 ? "aspect-[4/3]" : "aspect-square")} />)}
        </div>
      ) : <Quote className="h-7 w-7 text-primary/30" aria-hidden />}
      <Stars n={t.rating} />
      {t.title && <p className="font-semibold text-secondary">{t.title}</p>}
      {t.body && <p className="line-clamp-4 text-sm text-zinc-600">{t.body}</p>}
      <div className="flex flex-wrap gap-1.5 text-xs">
        {t.source === "PRODUCT_REVIEW" && <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">🟢 Verified Purchase</span>}
        {t.source === "GOOGLE" && <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-700">⭐ Google Review</span>}
        {t.productName && <span className="rounded-full bg-zinc-100 px-2 py-0.5 font-medium text-zinc-600">📦 {t.productName}</span>}
      </div>
      <div className="flex items-center gap-3">
        {t.customerAvatarUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={t.customerAvatarUrl} alt="" referrerPolicy="no-referrer" className="h-10 w-10 rounded-full object-cover" />
          : <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary" aria-hidden>{initials}</span>}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-secondary">{t.customerName || "Customer name"}</p>
          {t.customerHandle && <p className="truncate text-xs text-zinc-500">{t.customerHandle}</p>}
          {t.customerLocation && <p className="truncate text-[11px] text-zinc-400">{t.customerLocation}</p>}
        </div>
      </div>
    </article>
  );
}
