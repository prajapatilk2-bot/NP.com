import Link from "next/link";
import { SafeImage } from "@/components/ui/SafeImage";
import { ResponsiveMedia } from "@/components/media/ResponsiveMedia";
import type { Category } from "@/types/api";

export function CategoryTiles({ categories }: { categories: Category[] }) {
  if (categories.length === 0) return null;
  return (
    <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6" aria-labelledby="cats-h">
      <h2 id="cats-h" className="mb-6 font-display text-2xl font-bold text-secondary">Shop by category</h2>
      <ul className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-4">
        {categories.slice(0, 8).map((c) => (
          <li key={c.id}>
            <Link href={`/shop/${c.slug}`} className="group relative block aspect-[4/3] overflow-hidden rounded-2xl bg-secondary">
              {c.imageMedia ? (
                <ResponsiveMedia
                  url={c.imageMedia.url}
                  alt=""
                  variants={c.imageMedia.variants}
                  blurDataUrl={c.imageMedia.blurDataUrl}
                  width={c.imageMedia.width}
                  height={c.imageMedia.height}
                  focalX={c.imageMedia.focalX}
                  focalY={c.imageMedia.focalY}
                  sizes="(min-width: 768px) 25vw, 50vw"
                  className="absolute inset-0 opacity-70 transition-transform duration-300 group-hover:scale-105"
                  imgClassName="h-full w-full object-cover"
                />
              ) : (
                <SafeImage src={c.imageUrl} alt="" fill sizes="(min-width: 768px) 25vw, 50vw" className="object-cover opacity-70 transition-transform duration-300 group-hover:scale-105" />
              )}
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-4 font-display font-bold text-white">{c.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
