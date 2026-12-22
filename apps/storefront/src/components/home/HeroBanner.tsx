import Link from "next/link";
import { ArtDirectedMedia } from "@/components/media/ArtDirectedMedia";
import { Button } from "@/components/ui/Button";
import type { Banner } from "@/types/api";

/** Hero is pulled up under the transparent header (-mt-16). Falls back to a branded gradient when no banner exists. */
export function HeroBanner({ banner }: { banner: Banner | null }) {
  return (
    <section className="relative -mt-16 flex min-h-[32rem] items-end overflow-hidden bg-gradient-to-br from-secondary via-secondary to-primary-dark text-white md:min-h-[38rem]" aria-label="Featured">
      {banner && (
        <>
          {/* One art-directed element: desktop / tablet / mobile assets (fallback mobile -> tablet -> desktop), LCP so eager.
              Banners without a Media record yet still render from their plain URLs. */}
          <ArtDirectedMedia
            desktop={banner.imageMedia ?? { url: banner.imageUrl }}
            tablet={banner.tabletImageMedia ?? (banner.tabletImageUrl ? { url: banner.tabletImageUrl } : null)}
            mobile={banner.mobileImageMedia ?? (banner.mobileImageUrl ? { url: banner.mobileImageUrl } : null)}
            alt={banner.altText ?? banner.name}
            sizes="100vw"
            loading="eager"
            className="absolute inset-0"
          />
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
