"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";

export interface MediaVariant { w: number; url: string; format: string }

export interface ResponsiveMediaProps {
  /** Primary URL (original or best available). */
  url: string;
  /** Alt text for images. */
  alt?: string;
  /** Variants from the Media record (AVIF + WebP at multiple widths). */
  variants?: MediaVariant[] | null;
  /** Low-quality placeholder data-URL for blur-up effect. */
  blurDataUrl?: string | null;
  /** Width/height for aspect-ratio box. */
  width?: number | null;
  height?: number | null;
  /** CSS sizes attribute, e.g. "(max-width: 768px) 100vw, 50vw". */
  sizes?: string;
  /** Object-fit strategy. Default "cover". */
  fit?: "cover" | "contain" | "fill";
  /** Focal point [0–1]. Default 0.5/0.5. */
  focalX?: number | null;
  focalY?: number | null;
  /** Pass "eager" for LCP images, otherwise lazy. */
  loading?: "lazy" | "eager";
  className?: string;
  imgClassName?: string;
  /** Extra inline style applied to the inner <img> (e.g. zoom transform). Merged with focal-point style. */
  imgStyle?: React.CSSProperties;
  /** Kind — video requires autoplay/loop/muted toggles. */
  kind?: "IMAGE" | "VIDEO";
  /** Poster image URL for video. */
  posterUrl?: string | null;
  autoplay?: boolean;
  loop?: boolean;
  muted?: boolean;
  /** Show native video controls (off by default — banners are silent loops). */
  controls?: boolean;
}

/** Build srcset from variants for a given format. */
function buildSrcSet(variants: MediaVariant[], format: string): string {
  return variants
    .filter((v) => v.format === format)
    .sort((a, b) => a.w - b.w)
    .map((v) => `${v.url} ${v.w}w`)
    .join(", ");
}

/**
 * Responsive image using <picture> with AVIF → WebP → JPEG/original fallback.
 * Supports blur-up placeholder, focal-point object-position, art-direction via variants.
 * CLS=0 when width+height are provided (aspect-ratio box).
 */
export function ResponsiveMedia({
  url, alt = "", variants, blurDataUrl, width, height, sizes = "100vw", fit = "cover",
  focalX = 0.5, focalY = 0.5, loading = "lazy", className, imgClassName, imgStyle,
  kind = "IMAGE", posterUrl, autoplay = true, loop = true, muted = true, controls = false,
}: ResponsiveMediaProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  // IntersectionObserver autoplay for video
  useEffect(() => {
    if (kind !== "VIDEO" || !autoplay) return;
    const el = videoRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry?.isIntersecting) void el.play().catch(() => undefined); else el.pause(); },
      { threshold: 0.25 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [kind, autoplay]);

  const focalStyle: React.CSSProperties = {
    objectFit: fit,
    objectPosition: `${(focalX ?? 0.5) * 100}% ${(focalY ?? 0.5) * 100}%`,
  };

  const aspectStyle: React.CSSProperties = width && height
    ? { aspectRatio: `${width} / ${height}` }
    : {};

  if (kind === "VIDEO") {
    return (
      <div className={cn("overflow-hidden", className)} style={aspectStyle}>
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video
          ref={videoRef}
          poster={posterUrl ?? undefined}
          autoPlay={autoplay}
          loop={loop}
          muted={muted}
          controls={controls}
          playsInline
          className={cn("h-full w-full", imgClassName)}
          style={focalStyle}>
          <source src={url} />
        </video>
      </div>
    );
  }

  const avifSrcSet = variants ? buildSrcSet(variants, "avif") : "";
  const webpSrcSet = variants ? buildSrcSet(variants, "webp") : "";

  return (
    <div
      className={cn("overflow-hidden", className)}
      style={{ ...aspectStyle, ...(blurDataUrl ? { backgroundImage: `url(${blurDataUrl})`, backgroundSize: "cover" } : {}) }}>
      <picture>
        {avifSrcSet && <source type="image/avif" srcSet={avifSrcSet} sizes={sizes} />}
        {webpSrcSet && <source type="image/webp" srcSet={webpSrcSet} sizes={sizes} />}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={alt}
          loading={loading}
          decoding="async"
          width={width ?? undefined}
          height={height ?? undefined}
          sizes={sizes}
          className={cn("h-full w-full", imgClassName)}
          style={{ ...focalStyle, ...imgStyle }}
        />
      </picture>
    </div>
  );
}
