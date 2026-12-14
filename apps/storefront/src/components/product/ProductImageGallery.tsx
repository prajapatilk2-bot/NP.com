"use client";

import "keen-slider/keen-slider.min.css";
import { useKeenSlider } from "keen-slider/react";
import { useState, type MouseEvent } from "react";
import { SafeImage } from "@/components/ui/SafeImage";
import { ResponsiveMedia } from "@/components/media/ResponsiveMedia";
import { cn } from "@/lib/cn";
import type { ProductImage } from "@/types/api";

/** Desktop: main image + thumbnails with hover-zoom. Mobile: swipe carousel with dots. */
export function ProductImageGallery({ images, name }: { images: ProductImage[]; name: string }) {
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const [slide, setSlide] = useState(0);
  const [sliderRef] = useKeenSlider<HTMLDivElement>({ initial: 0, slideChanged: (s) => setSlide(s.track.details.rel) });
  const list = images.length ? images : [{ url: "", altText: name } as ProductImage];
  const current = list[Math.min(active, list.length - 1)] as ProductImage;

  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setZoom({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
  };

  return (
    <div>
      {/* Mobile: swipe carousel */}
      <div className="md:hidden">
        <div ref={sliderRef} className="keen-slider overflow-hidden rounded-2xl bg-zinc-50">
          {list.map((img, i) => (
            <div key={`${img.url}-${i}`} className="keen-slider__slide relative aspect-square">
              {img.media ? (
                <ResponsiveMedia
                  url={img.media.url}
                  alt={img.altText ?? name}
                  variants={img.media.variants}
                  blurDataUrl={img.media.blurDataUrl}
                  width={img.media.width}
                  height={img.media.height}
                  focalX={img.media.focalX}
                  focalY={img.media.focalY}
                  fit="contain"
                  sizes="100vw"
                  loading={i === 0 ? "eager" : "lazy"}
                  className="absolute inset-0"
                  imgClassName="h-full w-full object-contain"
                />
              ) : (
                <SafeImage src={img.url} alt={img.altText ?? name} fill sizes="100vw" priority={i === 0} className="object-contain" />
              )}
            </div>
          ))}
        </div>
        {list.length > 1 && (
          <div className="mt-3 flex justify-center gap-1.5" aria-hidden>
            {list.map((_, i) => <span key={i} className={cn("h-1.5 rounded-full transition-all", i === slide ? "w-5 bg-primary" : "w-1.5 bg-zinc-300")} />)}
          </div>
        )}
      </div>

      {/* Desktop: main + thumbs + zoom */}
      <div className="hidden gap-4 md:flex">
        {list.length > 1 && (
          <div className="flex w-20 shrink-0 flex-col gap-3" role="tablist" aria-label="Product images">
            {list.map((img, i) => (
              <button key={`${img.url}-${i}`} type="button" role="tab" aria-selected={i === active} aria-label={`Show image ${i + 1}`} onClick={() => setActive(i)} className={cn("relative aspect-square overflow-hidden rounded-xl border-2 bg-zinc-50", i === active ? "border-primary" : "border-transparent hover:border-zinc-300")}>
                {img.media ? (
                  <ResponsiveMedia
                    url={img.media.url}
                    alt=""
                    variants={img.media.variants}
                    blurDataUrl={img.media.blurDataUrl}
                    sizes="80px"
                    className="absolute inset-0"
                    imgClassName="h-full w-full object-cover"
                  />
                ) : (
                  <SafeImage src={img.url} alt="" fill sizes="80px" className="object-cover" />
                )}
              </button>
            ))}
          </div>
        )}
        <div className="relative aspect-square flex-1 cursor-zoom-in overflow-hidden rounded-2xl bg-zinc-50" onMouseMove={onMove} onMouseLeave={() => setZoom(null)}>
          {current.media ? (
            <ResponsiveMedia
              url={current.media.url}
              alt={current.altText ?? name}
              variants={current.media.variants}
              blurDataUrl={current.media.blurDataUrl}
              width={current.media.width}
              height={current.media.height}
              focalX={current.media.focalX}
              focalY={current.media.focalY}
              fit="contain"
              sizes="(min-width: 1024px) 28vw, 50vw"
              loading="eager"
              className="absolute inset-0"
              imgClassName="h-full w-full object-contain transition-transform duration-150 ease-out"
              imgStyle={zoom ? { transform: "scale(2)", transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined}
            />
          ) : (
            <SafeImage
              src={current.url}
              alt={current.altText ?? name}
              fill
              sizes="(min-width: 1024px) 28vw, 50vw"
              priority
              className="object-contain transition-transform duration-150 ease-out"
              style={zoom ? { transform: "scale(2)", transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined}
            />
          )}
        </div>
      </div>
    </div>
  );
}
