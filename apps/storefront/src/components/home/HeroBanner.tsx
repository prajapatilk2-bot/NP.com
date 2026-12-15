import Link from "next/link";
import { SafeImage } from "@/components/ui/SafeImage";
import { ResponsiveMedia } from "@/components/media/ResponsiveMedia";
import { Button } from "@/components/ui/Button";
import type { Banner } from "@/types/api";

/** Hero is pulled up under the transparent header (-mt-16). Falls back to a branded gradient when no banner exists. */
export function HeroBanner({ banner }: { banner: Banner | null }) {
  return (
    <section className="relative -mt-16 flex min-h-[32rem] items-end overflow-hidden bg-gradient-to-br from-secondary via-secondary to-primary-dark text-white md:min-h-[38rem]" aria-label="Featured">
      {banner && (
        <>
          {/* Desktop banner — LCP element: eager loading, responsive AVIF/WebP via ResponsiveMedia */}
          {banner.imageMedia ? (
            <ResponsiveMedia
              url={banner.imageMedia.url}
              alt={banner.altText ?? banner.name}
              variants={banner.imageMedia.variants}
              blurDataUrl={banner.imageMedia.blurDataUrl}
              width={banner.imageMedia.width}
              height={banner.imageMedia.height}
              focalX={banner.imageMedia.focalX}
              focalY={banner.imageMedia.focalY}
              sizes="100vw"
              loading="eager"
              className="absolute inset-0 hidden md:block"
              imgClassName="h-full w-full object-cover"
            />
          ) : (
            <SafeImage src={banner.imageUrl} alt={banner.altText ?? banner.name} fill priority sizes="100vw" className="hidden object-cover md:block" />
          )}
          {/* Mobile banner */}
          {(() => {
            const mob = banner.mobileImageMedia ?? banner.imageMedia;
            const mobUrl = banner.mobileImageUrl ?? banner.imageUrl;
            return mob ? (
              <ResponsiveMedia
                url={mob.url}
                alt=""
                variants={mob.variants}
                blurDataUrl={mob.blurDataUrl}
                width={mob.width}
                height={mob.height}
                focalX={mob.focalX}
                focalY={mob.focalY}
                sizes="100vw"
                loading="eager"
                className="absolute inset-0 md:hidden"
                imgClassName="h-full w-full object-cover"
              />
            ) : (
              <SafeImage src={mobUrl} alt="" fill priority sizes="100vw" className="object-cover md:hidden" />
            );
          })()}
          <div className="absolute inset-0 bg-gradient-to-t from-secondary/80 via-secondary/20 to-transparent" />
        </>
      )}
      <div className="relative mx-auto w-full max-w-7xl px-4 pb-14 pt-32 sm:px-6">
        <h1 className="max-w-2xl font-display text-4xl font-extrabold leading-tight sm:text-5xl md:text-6xl">Fuel Every <span className="text-primary">Rep.</span></h1>
        <p className="mt-4 max-w-lg text-lg text-zinc-200">Lab-tested sports nutrition, delivered across India.</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Button asChild size="lg"><Link href={banner?.linkUrl ?? "/products"}>Shop Now</Link></Button>
          <Button asChild size="lg" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white"><Link href="/products?sort=newest">New Arrivals</Link></Button>
        </div>
      </div>
    </section>
  );
}
