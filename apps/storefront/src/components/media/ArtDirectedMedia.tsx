"use client";

import { cn } from "@/lib/cn";
import { ResponsiveMedia, type MediaVariant } from "./ResponsiveMedia";

/** What a placement needs from a Media record. Also accepts a bare URL (legacy rows that have no Media record yet). */
export interface MediaLike {
  url: string;
  kind?: "IMAGE" | "VIDEO";
  variants?: MediaVariant[] | null;
  blurDataUrl?: string | null;
  width?: number | null;
  height?: number | null;
  focalX?: number | null;
  focalY?: number | null;
  posterUrl?: string | null;
  alt?: string | null;
  playback?: { autoplay: boolean; loop: boolean; muted: boolean } | null;
}

interface Props {
  desktop: MediaLike;
  tablet?: MediaLike | null;
  mobile?: MediaLike | null;
  alt?: string;
  sizes?: string;
  loading?: "lazy" | "eager";
  /** Wrapper classes (position/size). */
  className?: string;
  imgClassName?: string;
  fit?: "cover" | "contain" | "fill";
}

const TABLET_MIN = "(min-width: 768px)";
const DESKTOP_MIN = "(min-width: 1024px)";

const srcSet = (v: MediaVariant[] | null | undefined, format: string) =>
  (v ?? []).filter((x) => x.format === format).sort((a, b) => a.w - b.w).map((x) => `${x.url} ${x.w}w`).join(", ");

const pos = (m: MediaLike) => `${(m.focalX ?? 0.5) * 100}% ${(m.focalY ?? 0.5) * 100}%`;

/** One `<source>` per modern format plus the original file, all gated by the breakpoint's media query. */
function Sources({ m, media, sizes }: { m: MediaLike; media?: string; sizes: string }) {
  const avif = srcSet(m.variants, "avif");
  const webp = srcSet(m.variants, "webp");
  return (
    <>
      {avif && <source type="image/avif" srcSet={avif} sizes={sizes} media={media} />}
      {webp && <source type="image/webp" srcSet={webp} sizes={sizes} media={media} />}
      {media && <source srcSet={m.url} media={media} />}
    </>
  );
}

/**
 * Banner-style media with separate desktop / tablet / mobile assets.
 * Fallback order is mobile -> tablet -> desktop (a phone with no mobile asset gets the tablet one, else the desktop one;
 * a tablet with no tablet asset gets the desktop one). Images share a single <picture> so the browser downloads only the
 * file for its own breakpoint; if any resolved asset is a video, each breakpoint renders its own element and CSS shows one.
 */
export function ArtDirectedMedia({ desktop, tablet, mobile, alt = "", sizes = "100vw", loading = "lazy", className, imgClassName, fit = "cover" }: Props) {
  const d = desktop;
  const t = tablet ?? desktop;
  const m = mobile ?? tablet ?? desktop;
  const playback = (x: MediaLike) => ({ autoplay: x.playback?.autoplay ?? true, loop: x.playback?.loop ?? true, muted: x.playback?.muted ?? true });
  const isVideo = (x: MediaLike) => x.kind === "VIDEO";

  if (m === d && t === d) {
    return <ResponsiveMedia url={d.url} alt={alt || d.alt || ""} variants={d.variants} blurDataUrl={d.blurDataUrl} width={d.width} height={d.height}
      focalX={d.focalX} focalY={d.focalY} sizes={sizes} fit={fit} loading={loading} className={className} imgClassName={imgClassName}
      kind={isVideo(d) ? "VIDEO" : "IMAGE"} posterUrl={d.posterUrl} {...playback(d)} />;
  }

  if (isVideo(d) || isVideo(t) || isVideo(m)) {
    const layers: Array<[MediaLike, string]> = [[m, "block md:hidden"], [t, "hidden md:block lg:hidden"], [d, "hidden lg:block"]];
    return (
      <div className={cn("overflow-hidden", className)}>
        {layers.map(([x, vis], i) => (
          <ResponsiveMedia key={i} url={x.url} alt={alt || x.alt || ""} variants={x.variants} blurDataUrl={x.blurDataUrl} width={x.width} height={x.height}
            focalX={x.focalX} focalY={x.focalY} sizes={sizes} fit={fit} loading={loading} className={cn("h-full w-full", vis)} imgClassName={imgClassName}
            kind={isVideo(x) ? "VIDEO" : "IMAGE"} posterUrl={x.posterUrl} {...playback(x)} />
        ))}
      </div>
    );
  }

  const bg = m.blurDataUrl ?? t.blurDataUrl ?? d.blurDataUrl;
  return (
    <div className={cn("overflow-hidden", className)} style={bg ? { backgroundImage: `url(${bg})`, backgroundSize: "cover" } : undefined}>
      <picture>
        <Sources m={d} media={DESKTOP_MIN} sizes={sizes} />
        <Sources m={t} media={TABLET_MIN} sizes={sizes} />
        <Sources m={m} sizes={sizes} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={m.url} alt={alt || m.alt || ""} loading={loading} decoding="async" sizes={sizes}
          className={cn("h-full w-full [object-position:var(--fp-m)] md:[object-position:var(--fp-t)] lg:[object-position:var(--fp-d)]", imgClassName)}
          style={{ objectFit: fit, "--fp-m": pos(m), "--fp-t": pos(t), "--fp-d": pos(d) } as React.CSSProperties}
        />
      </picture>
    </div>
  );
}
