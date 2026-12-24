import type { Block, LinkTarget } from "@nutropact/blocks";
import { safeHtml } from "@/lib/safe-html";
import { getProductsByIds } from "@/lib/api/products";
import { toCardProduct } from "@/lib/product-utils";
import { ProductCard } from "@/components/product/ProductCard";
import { CertificatesLightbox } from "./CertificatesLightbox";
import { responsiveCols } from "./gridCols";
import { ArtDirectedMedia, type MediaLike } from "@/components/media/ArtDirectedMedia";
import { ResponsiveMedia } from "@/components/media/ResponsiveMedia";
import type { PublicSection } from "@/lib/api/product-sections";
import type { MediaData } from "@/types/api";

type MediaMap = Record<string, MediaData> | undefined;

/**
 * Resolve a LinkTarget to a URL string. If the input is already a string, return it as-is.
 * If it's a LinkTarget object, resolve internal references (page, product, category,
 * collection) to their public URLs. For external URLs, return as-is.
 */
function resolveLink(link: string | LinkTarget | null | undefined): string | undefined {
  if (!link) return undefined;
  if (typeof link === "string") return link;
  switch (link.type) {
    case "page":
      return `/p/${link.pageId}`;
    case "product":
      return `/products/${link.productId}`;
    case "category":
      return `/shop/${link.categoryId}`;
    case "collection":
      return `/collections/${link.collectionId}`;
    case "faq":
      return `#faq-${link.faqId}`;
    case "url":
      return link.url;
    case "phone":
      return `tel:${link.value}`;
    case "email":
      return `mailto:${link.value}`;
    case "whatsapp":
      return `https://wa.me/${link.value}`;
    case "anchor":
      return `#${link.anchor}`;
    default:
      return undefined;
  }
}


/**
 * Renders a block image through ResponsiveMedia. When the Media record resolves we get AVIF/WebP srcsets, blur-up and focal point;
 * if it does not (legacy reference, record deleted) we fall back to the stored externalUrl so nothing disappears from the page.
 */
function BlockImage({ mediaId, externalUrl, media, alt, sizes, className, imgClassName, fit }: {
  mediaId?: string; externalUrl?: string; media: MediaMap; alt?: string; sizes?: string; className?: string; imgClassName?: string; fit?: "cover" | "contain" | "fill";
}) {
  const m = mediaId ? media?.[mediaId] : undefined;
  const url = m?.url ?? externalUrl;
  if (!url) return null;
  return (
    <ResponsiveMedia
      url={url} alt={alt || m?.alt || ""} variants={m?.variants} blurDataUrl={m?.blurDataUrl}
      width={m?.width} height={m?.height} focalX={m?.focalX} focalY={m?.focalY}
      sizes={sizes} fit={fit} className={className} imgClassName={imgClassName}
    />
  );
}

// ─── Individual block renderers ───────────────────────────────────────────────

function HeadingBlock({ props }: { props: Extract<Block, { type: "heading" }>["props"] }) {
  const Tag = props.level ?? "h2";
  const align = props.align === "center" ? "text-center" : props.align === "right" ? "text-right" : "text-left";
  return <Tag className={`font-display font-bold text-secondary ${align}`} style={props.color ? { color: props.color } : undefined}>{props.text}</Tag>;
}

function RichTextBlock({ props }: { props: Extract<Block, { type: "richText" }>["props"] }) {
  const safe = safeHtml(props.html);
  return <div className="prose prose-zinc max-w-none" dangerouslySetInnerHTML={{ __html: safe }} />;
}

function ImageBlock({ props, media }: { props: Extract<Block, { type: "image" }>["props"]; media: MediaMap }) {
  if (!props.mediaId && !props.externalUrl) return null;
  const widthClass = props.width === "narrow" ? "max-w-sm mx-auto" : props.width === "normal" ? "max-w-2xl mx-auto" : props.width === "wide" ? "max-w-5xl mx-auto" : "w-full";
  const img = <BlockImage mediaId={props.mediaId} externalUrl={props.externalUrl} media={media} alt={props.altText} sizes="(max-width: 768px) 100vw, 1024px" className={`${widthClass} rounded-xl`} />;
  if (props.linkUrl) return <a href={resolveLink(props.linkUrl)}>{img}</a>;
  return img;
}

function VideoBlock({ props, media }: { props: Extract<Block, { type: "video" }>["props"]; media: MediaMap }) {
  if (props.youtubeId) {
    return (
      <div className="relative aspect-video w-full overflow-hidden rounded-xl">
        <iframe
          src={`https://www.youtube.com/embed/${props.youtubeId}${props.autoplay ? "?autoplay=1&mute=1" : ""}`}
          className="absolute inset-0 h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          loading="lazy"
        />
      </div>
    );
  }
  const m = props.mediaId ? media?.[props.mediaId] : undefined;
  if (m && m.kind === "VIDEO") {
    const poster = (props.posterMediaId ? media?.[props.posterMediaId]?.url : undefined) ?? props.posterExternalUrl ?? m.posterUrl;
    return (
      <ResponsiveMedia
        kind="VIDEO" url={m.url} posterUrl={poster} width={m.width} height={m.height} controls
        autoplay={props.autoplay} loop={props.loop} muted={props.muted} className="w-full rounded-xl" fit="contain"
      />
    );
  }
  if (props.url) {
    return (
      <video src={props.url} className="w-full rounded-xl" controls autoPlay={props.autoplay} loop={props.loop} muted={props.muted} playsInline poster={(props.posterMediaId ? media?.[props.posterMediaId]?.url : undefined) ?? props.posterExternalUrl}>
        Your browser does not support the video tag.
      </video>
    );
  }
  return null;
}

function BannerStripBlock({ props, media }: { props: Extract<Block, { type: "bannerStrip" }>["props"]; media: MediaMap }) {
  const pick = (id?: string, url?: string): MediaLike | null => {
    const m = id ? media?.[id] : undefined;
    return m ?? (url ? { url } : null);
  };
  const desktop = pick(props.mediaId, props.externalUrl);
  if (!desktop) return null;
  const heights = { sm: "h-32", md: "h-64", lg: "h-96", auto: "h-auto" };
  const heightClass = heights[props.height ?? "auto"];
  const inner = (
    <div className={`relative w-full overflow-hidden ${heightClass}`}>
      <ArtDirectedMedia
        desktop={desktop} tablet={pick(props.tabletMediaId, props.tabletExternalUrl)} mobile={pick(props.mobileMediaId, props.mobileExternalUrl)}
        alt={props.altText} sizes="100vw" className="h-full w-full"
      />
      {props.overlayText && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-2xl font-bold text-white drop-shadow-lg">{props.overlayText}</span>
        </div>
      )}
    </div>
  );
  if (props.linkUrl) return <a href={resolveLink(props.linkUrl)} className="block">{inner}</a>;
  return inner;
}

function ImageGridBlock({ props, media }: { props: Extract<Block, { type: "imageGrid" }>["props"]; media: MediaMap }) {
  const gaps = { none: "gap-0", sm: "gap-2", md: "gap-4", lg: "gap-6" };
  return (
    <div className={`grid ${gaps[props.gap ?? "md"]} ${responsiveCols(props.columns)}`}>
      {props.items.map((item, i) => {
        if (!item.mediaId && !item.externalUrl) return null;
        const img = <BlockImage key={i} mediaId={item.mediaId} externalUrl={item.externalUrl} media={media} alt={item.altText} sizes={`(max-width: 640px) 50vw, ${Math.round(100 / Math.max(props.columns, 1))}vw`} className="w-full rounded-lg" />;
        return item.linkUrl ? <a key={i} href={resolveLink(item.linkUrl)}>{img}</a> : img;
      })}
    </div>
  );
}

function IconFeaturesBlock({ props, media }: { props: Extract<Block, { type: "iconFeatures" }>["props"]; media: MediaMap }) {
  const align = props.align === "center" ? "items-center text-center" : "items-start";
  return (
    <div className={`grid gap-6 ${responsiveCols(props.columns)}`}>
      {props.items.map((item, i) => (
        <div key={i} className={`flex flex-col gap-3 ${align}`}>
          {(item.iconMediaId || item.iconExternalUrl || item.iconEmoji) && (
            item.iconEmoji
              ? <span className="text-4xl">{item.iconEmoji}</span>
              : <BlockImage mediaId={item.iconMediaId} externalUrl={item.iconExternalUrl} media={media} sizes="48px" fit="contain" className="h-12 w-12" />
          )}
          <h3 className="font-semibold text-secondary">{item.title}</h3>
          {item.description && <p className="text-sm text-zinc-600">{item.description}</p>}
        </div>
      ))}
    </div>
  );
}

function TwoColumnBlock({ props, media }: { props: Extract<Block, { type: "twoColumn" }>["props"]; media: MediaMap }) {
  // Stacked (full width) on phones; the ratio only applies side by side from md. gap-8 is subtracted so the columns never wrap.
  const ratioMap: Record<string, [string, string]> = {
    "50/50": ["md:w-[calc(50%-1rem)]", "md:w-[calc(50%-1rem)]"], "60/40": ["md:w-[calc(60%-1rem)]", "md:w-[calc(40%-1rem)]"], "40/60": ["md:w-[calc(40%-1rem)]", "md:w-[calc(60%-1rem)]"],
    "33/67": ["md:w-[calc(33.333%-1rem)]", "md:w-[calc(66.667%-1rem)]"], "67/33": ["md:w-[calc(66.667%-1rem)]", "md:w-[calc(33.333%-1rem)]"],
  };
  const [lClass, rClass] = ratioMap[props.ratio ?? "50/50"] ?? ratioMap["50/50"]!;

  const imgSide = props.imageLeft ? (
    <BlockImage mediaId={props.leftMediaId} externalUrl={props.leftExternalUrl} media={media} sizes="(max-width: 768px) 100vw, 50vw" className="w-full rounded-xl" />
  ) : (
    <BlockImage mediaId={props.rightMediaId} externalUrl={props.rightExternalUrl} media={media} sizes="(max-width: 768px) 100vw, 50vw" className="w-full rounded-xl" />
  );
  const textSide = props.imageLeft
    ? (props.rightHtml ? <div className="prose prose-zinc max-w-none" dangerouslySetInnerHTML={{ __html: safeHtml(props.rightHtml) }} /> : null)
    : (props.leftHtml ? <div className="prose prose-zinc max-w-none" dangerouslySetInnerHTML={{ __html: safeHtml(props.leftHtml) }} /> : null);

  const left = props.imageLeft ? imgSide : textSide;
  const right = props.imageLeft ? textSide : imgSide;

  return (
    <div className={`flex flex-wrap gap-8 ${props.reverseOnMobile ? "flex-col-reverse md:flex-row" : "flex-col md:flex-row"}`}>
      <div className={`w-full ${lClass} min-w-0`}>{left}</div>
      <div className={`w-full ${rClass} min-w-0`}>{right}</div>
    </div>
  );
}

function NutritionTableBlock({ props }: { props: Extract<Block, { type: "nutritionTable" }>["props"] }) {
  return (
    <div className="overflow-x-auto">
      {(props.servingSize || props.servingsPerPack) && (
        <p className="mb-2 text-sm text-zinc-500">
          {props.servingSize && <>Serving size: <strong>{props.servingSize}</strong></>}
          {props.servingSize && props.servingsPerPack && " · "}
          {props.servingsPerPack && <>Servings per pack: <strong>{props.servingsPerPack}</strong></>}
        </p>
      )}
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="bg-zinc-100">
            <th className="p-2 text-left font-semibold text-zinc-700">Nutrient</th>
            {props.rows[0]?.per100g !== undefined && <th className="p-2 text-right font-semibold text-zinc-700">Per 100g</th>}
            {props.rows[0]?.perServing !== undefined && <th className="p-2 text-right font-semibold text-zinc-700">Per serving</th>}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row, i) => (
            <tr key={i} className="border-b border-zinc-100">
              <td className={`p-2 text-zinc-700 ${row.indent ? "pl-6" : ""}`}>{row.nutrient}{row.unit ? ` (${row.unit})` : ""}</td>
              {row.per100g !== undefined && <td className="p-2 text-right text-zinc-600">{row.per100g}</td>}
              {row.perServing !== undefined && <td className="p-2 text-right text-zinc-600">{row.perServing}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {props.disclaimer && <p className="mt-2 text-xs text-zinc-400">{props.disclaimer}</p>}
    </div>
  );
}

function ComparisonTableBlock({ props }: { props: Extract<Block, { type: "comparisonTable" }>["props"] }) {
  return (
    <div className="overflow-x-auto">
      {props.title && <h3 className="mb-4 font-display text-xl font-bold text-secondary">{props.title}</h3>}
      <table className="w-full min-w-[30rem] text-sm border-collapse">
        <thead>
          <tr>
            <th className="p-3 text-left" />
            {props.columns.map((col, i) => (
              <th key={i} className={`whitespace-nowrap p-3 text-center font-semibold ${col.isHighlighted ? "bg-primary text-white rounded-t-lg" : "text-zinc-700"}`}>
                {col.label}
                {col.badgeText && <span className="ml-1 rounded bg-white/20 px-1.5 py-0.5 text-xs">{col.badgeText}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row, i) => (
            <tr key={i} className={`border-b border-zinc-100 ${row.isHeaderRow ? "bg-zinc-50 font-semibold" : ""}`}>
              <td className="p-3 text-zinc-700">{row.feature}</td>
              {row.values.map((val, j) => (
                <td key={j} className={`p-3 text-center ${props.columns[j]?.isHighlighted ? "bg-primary/5 font-medium text-primary" : "text-zinc-600"}`}>
                  {val === "true" || val === "✓" ? "✓" : val === "false" || val === "✗" ? "✗" : val}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StepsListBlock({ props, media }: { props: Extract<Block, { type: "stepsList" }>["props"]; media: MediaMap }) {
  return (
    <ol className="space-y-6">
      {props.steps.map((step, i) => (
        <li key={i} className="flex gap-4">
          {props.style === "numbered" && (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-white">
              {i + 1}
            </span>
          )}
          {(step.mediaId || step.externalUrl) && props.style === "icons" && (
            <BlockImage mediaId={step.mediaId} externalUrl={step.externalUrl} media={media} sizes="32px" fit="contain" className="h-8 w-8 shrink-0" />
          )}
          <div>
            <h3 className="font-semibold text-secondary">{step.title}</h3>
            {step.description && <p className="mt-1 text-sm text-zinc-600">{step.description}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

function AccordionBlock({ props }: { props: Extract<Block, { type: "accordion" }>["props"] }) {
  return (
    <div className="divide-y divide-zinc-200 rounded-xl border border-zinc-200">
      {props.items.map((item, i) => (
        <details key={i} className="group px-5 py-4" open={item.isOpenByDefault}>
          <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-secondary">
            {item.question}
            <span className="ml-4 shrink-0 text-zinc-400 transition-transform group-open:rotate-180">▾</span>
          </summary>
          <p className="mt-3 text-sm text-zinc-600">{item.answer}</p>
        </details>
      ))}
    </div>
  );
}

function CertificatesBlock({ props, media }: { props: Extract<Block, { type: "certificates" }>["props"]; media: MediaMap }) {
  const items = props.items.flatMap((item) => {
    const m: MediaLike | undefined = (item.mediaId ? media?.[item.mediaId] : undefined) ?? (item.externalUrl ? { url: item.externalUrl } : undefined);
    return m ? [{ name: item.name, description: item.description, media: m }] : [];
  });
  if (!items.length) return null;
  return <CertificatesLightbox items={items} columns={props.columns} />;
}

/** Real product cards for the picked ids (inactive/deleted products are skipped by the API). */
async function ProductCarouselBlock({ props }: { props: Extract<Block, { type: "productCarousel" }>["props"] }) {
  const r = await getProductsByIds(props.productIds);
  const products = (r.data ?? []).map(toCardProduct);
  if (!products.length) return null;
  return (
    <div>
      {props.title && <h3 className="mb-4 font-display text-xl font-bold text-secondary">{props.title}</h3>}
      <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0" aria-label={props.title ?? "Products"}>
        {products.map((p) => (
          <li key={p.id} className="w-44 shrink-0 snap-start sm:w-56"><ProductCard product={p} /></li>
        ))}
      </ul>
    </div>
  );
}

function CtaButtonBlock({ props }: { props: Extract<Block, { type: "ctaButton" }>["props"] }) {
  const alignClass = props.align === "center" ? "text-center" : props.align === "right" ? "text-right" : "text-left";
  const variants = {
    primary: "bg-primary text-white hover:bg-primary-dark",
    secondary: "bg-secondary text-white hover:bg-secondary/90",
    outline: "border border-primary text-primary hover:bg-primary/5",
    ghost: "text-primary hover:underline",
  };
  const sizes = { sm: "px-4 py-2 text-sm", md: "px-6 py-3", lg: "px-8 py-4 text-lg" };
  return (
    <div className={alignClass}>
      <a
        href={resolveLink(props.linkUrl)}
        target={props.openInNewTab ? "_blank" : undefined}
        rel={props.openInNewTab ? "noopener noreferrer" : undefined}
        className={`inline-flex items-center justify-center rounded-lg font-semibold transition-colors ${variants[props.variant ?? "primary"]} ${sizes[props.size ?? "md"]}`}
      >
        {props.text}
      </a>
    </div>
  );
}

function DividerBlock({ props }: { props: Extract<Block, { type: "divider" }>["props"] }) {
  const margins = { none: "my-0", sm: "my-4", md: "my-8", lg: "my-16" };
  if (props.style === "none") return <div className={margins[props.margin ?? "md"]} />;
  return (
    <hr
      className={margins[props.margin ?? "md"]}
      style={{ borderTopStyle: props.style ?? "solid", borderTopWidth: props.thickness ?? 1, borderColor: props.color ?? undefined }}
    />
  );
}

function SpacerBlock({ props }: { props: Extract<Block, { type: "spacer" }>["props"] }) {
  const heights = { xs: "h-2", sm: "h-4", md: "h-8", lg: "h-16", xl: "h-24", "2xl": "h-32" };
  return <div className={heights[props.height ?? "md"]} aria-hidden />;
}

// ─── Page-level block renderers ───────────────────────────────────────────────

function HeroBannerBlock({ props, media }: { props: Extract<Block, { type: "heroBanner" }>["props"]; media: MediaMap }) {
  const m = props.mediaId ? media?.[props.mediaId] : undefined;
  const url = m?.url ?? props.externalUrl;
  const heightClass = { sm: "h-48", md: "h-64", lg: "h-96", auto: "h-auto" }[props.height ?? "auto"];
  const alignClass = { left: "items-start", center: "items-center", right: "items-end" }[props.align ?? "center"];
  return (
    <div className={`relative w-full overflow-hidden rounded-xl bg-zinc-100 ${heightClass} flex ${alignClass} justify-center`}>
      {url && <BlockImage mediaId={props.mediaId} externalUrl={props.externalUrl} media={media} alt={props.altText} sizes="100vw" className="absolute inset-0 w-full h-full object-cover" fit="cover" />}
      <div className="relative z-10 w-full px-6 py-4 text-center">
        {props.heading && <h1 className="mb-2 font-display text-3xl font-bold text-secondary">{props.heading}</h1>}
        {props.subheading && <p className="mb-4 text-zinc-600">{props.subheading}</p>}
        {props.ctaText && props.linkUrl && <a href={resolveLink(props.linkUrl)} className="inline-flex items-center rounded-lg bg-primary text-white px-6 py-2.5 font-semibold hover:bg-primary-dark">{props.ctaText}</a>}
      </div>
    </div>
  );
}

async function ProductGridBlock({ props }: { props: Extract<Block, { type: "productGrid" }>["props"] }) {
  let productIds: string[] = props.productIds;
  if (props.source === "rules" && !productIds.length) {
    // Rule-based grids are resolved by the API at render time via a public endpoint; fall back to empty until 3c wiring.
    productIds = [];
  }
  if (!productIds.length) return null;
  const r = await getProductsByIds(productIds.slice(0, props.limit));
  const products = (r.data ?? []).map(toCardProduct);
  if (!products.length) return null;
  return (
    <div>
      {props.title && <h3 className="mb-4 font-display text-xl font-bold text-secondary">{props.title}</h3>}
      <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0" aria-label={props.title ?? "Products"}>
        {products.map((p) => (
          <li key={p.id} className="w-44 shrink-0 snap-start sm:w-56"><ProductCard product={p} /></li>
        ))}
      </ul>
    </div>
  );
}

function CategoryGridBlock({ props, media }: { props: Extract<Block, { type: "categoryGrid" }>["props"]; media: MediaMap }) {
  if (!props.categoryIds.length) return null;
  const cols = responsiveCols(props.columns);
  return (
    <div className={`grid gap-4 ${cols}`}>
      {props.categoryIds.map((catId, i) => (
        <div key={i} className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-center">
          <p className="text-sm font-medium text-zinc-700">Category {catId.slice(-4)}</p>
        </div>
      ))}
    </div>
  );
}

function CollectionCarouselBlock({ props }: { props: Extract<Block, { type: "collectionCarousel" }>["props"] }) {
  // Placeholder until Phase 3c collections are wired.
  return props.title ? <h3 className="mb-4 font-display text-xl font-bold text-secondary">{props.title}</h3> : null;
}

function TestimonialsBlock({ props, media }: { props: Extract<Block, { type: "testimonials" }>["props"]; media: MediaMap }) {
  if (!props.items.length) return null;
  return (
    <div className="space-y-6">
      {props.title && <h3 className="mb-4 font-display text-xl font-bold text-secondary">{props.title}</h3>}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {props.items.map((t, i) => (
          <div key={i} className="rounded-xl border border-zinc-200 bg-white p-4">
            {(t.mediaId || t.mediaId) && <BlockImage mediaId={t.mediaId} media={media} sizes="48px" className="h-12 w-12 rounded-full object-cover mx-auto mb-3" />}
            <p className="text-sm text-zinc-600 italic">“{t.text}”</p>
            <p className="mt-2 text-xs font-semibold text-secondary">{t.name}</p>
            {t.role && <p className="text-xs text-zinc-400">{t.role}</p>}
            {t.rating && <p className="text-xs text-amber-500">{Array.from({ length: t.rating }).map(() => "★").join("")}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

function CountdownTimerBlock({ props }: { props: Extract<Block, { type: "countdownTimer" }>["props"] }) {
  if (!props.endsAt) return null;
  return (
    <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-center">
      {props.title && <h3 className="mb-2 font-semibold text-secondary">{props.title}</h3>}
      <p className="text-sm font-mono font-bold text-secondary" id="countdown-timer">--:--:--:--</p>
      {props.message && <p className="mt-1 text-xs text-zinc-500">{props.message}</p>}
    </div>
  );
}

function NewsletterFormBlock({ props }: { props: Extract<Block, { type: "newsletterForm" }>["props"] }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-6">
      {props.title && <h3 className="mb-2 font-display text-xl font-bold text-secondary">{props.title}</h3>}
      {props.description && <p className="mb-4 text-sm text-zinc-600">{props.description}</p>}
      <form className="flex flex-col sm:flex-row gap-3" action="/api/newsletter" method="POST" noValidate>
        <input name="email" type="email" placeholder="you@example.com" className="flex-1 input" required />
        <button type="submit" className="btn-primary">Subscribe</button>
      </form>
      {props.successMessage && <p className="mt-3 text-xs text-green-600">{props.successMessage}</p>}
    </div>
  );
}

function ContactFormBlock({ props }: { props: Extract<Block, { type: "contactForm" }>["props"] }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-6">
      {props.title && <h3 className="mb-2 font-display text-xl font-bold text-secondary">{props.title}</h3>}
      {props.description && <p className="mb-4 text-sm text-zinc-600">{props.description}</p>}
      <form className="space-y-3" action="/api/contact" method="POST" noValidate>
        {/* Honeypot: hidden from users, filled by bots → rejected by the API. */}
        <input name="website" type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ display: "none" }} />
        <input name="name" placeholder="Your name" className="input" required />
        <input name="email" type="email" placeholder="you@example.com" className="input" required />
        <textarea name="message" rows={3} placeholder="Your message" className="input" required />
        <button type="submit" className="btn-primary">Send</button>
      </form>
      {props.successMessage && <p className="mt-3 text-xs text-green-600">{props.successMessage}</p>}
    </div>
  );
}

function EmbedBlock({ props }: { props: Extract<Block, { type: "embed" }>["props"] }) {
  let html = "";
  try {
    const u = new URL(props.url);
    if (u.hostname === "www.youtube.com" || u.hostname === "youtube.com" || u.hostname === "m.youtube.com") {
      const id = u.searchParams.get("v") || u.pathname.split("/").pop();
      if (id) html = `<iframe width="100%" height="100%" src="https://www.youtube.com/embed/${id}" title="YouTube embed" frameborder="0" sandbox="allow-scripts allow-same-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
    } else if (u.hostname === "youtu.be") {
      const id = u.pathname.slice(1);
      if (id) html = `<iframe width="100%" height="100%" src="https://www.youtube.com/embed/${id}" title="YouTube embed" frameborder="0" allowfullscreen></iframe>`;
    } else if (u.hostname === "vimeo.com" || u.hostname === "player.vimeo.com") {
      const id = u.pathname.slice(1);
      if (id) html = `<iframe width="100%" height="100%" src="https://player.vimeo.com/video/${id}" title="Vimeo embed" frameborder="0" allowfullscreen></iframe>`;
    } else if (u.hostname === "maps.google.com" || u.hostname === "www.google.com") {
      html = `<iframe width="100%" height="100%" style="border:0" loading="lazy" allowfullscreen referrerpolicy="no-referrer-when-downgrade" src="${u.toString()}"></iframe>`;
    }
  } catch { /* invalid url -> render nothing */ }
  if (!html) return null;
  const ratio = { "16:9": "56.25%", "4:3": "75%", "21:9": "42.86%", auto: "100%" }[props.aspect ?? "16:9"];
  return (
    <div className="relative w-full overflow-hidden rounded-xl bg-zinc-100" style={{ paddingBottom: ratio }}>
      <div className="absolute inset-0 w-full h-full">{/* eslint-disable-next-line react/no-danger */}<div dangerouslySetInnerHTML={{ __html: html }} /></div>
    </div>
  );
}

// ─── Single block dispatcher ──────────────────────────────────────────────────

function SingleBlock({ block, media }: { block: Block; media: MediaMap }) {
  switch (block.type) {
    case "heading":         return <HeadingBlock props={block.props as Extract<Block, { type: "heading" }>["props"]} />;
    case "richText":        return <RichTextBlock props={block.props as Extract<Block, { type: "richText" }>["props"]} />;
    case "image":           return <ImageBlock props={block.props as Extract<Block, { type: "image" }>["props"]} media={media} />;
    case "video":           return <VideoBlock props={block.props as Extract<Block, { type: "video" }>["props"]} media={media} />;
    case "bannerStrip":     return <BannerStripBlock props={block.props as Extract<Block, { type: "bannerStrip" }>["props"]} media={media} />;
    case "imageGrid":       return <ImageGridBlock props={block.props as Extract<Block, { type: "imageGrid" }>["props"]} media={media} />;
    case "iconFeatures":    return <IconFeaturesBlock props={block.props as Extract<Block, { type: "iconFeatures" }>["props"]} media={media} />;
    case "twoColumn":       return <TwoColumnBlock props={block.props as Extract<Block, { type: "twoColumn" }>["props"]} media={media} />;
    case "nutritionTable":  return <NutritionTableBlock props={block.props as Extract<Block, { type: "nutritionTable" }>["props"]} />;
    case "comparisonTable": return <ComparisonTableBlock props={block.props as Extract<Block, { type: "comparisonTable" }>["props"]} />;
    case "stepsList":       return <StepsListBlock props={block.props as Extract<Block, { type: "stepsList" }>["props"]} media={media} />;
    case "accordion":
    case "faqList":         return <AccordionBlock props={block.props as Extract<Block, { type: "accordion" }>["props"]} />;
    case "certificates":    return <CertificatesBlock props={block.props as Extract<Block, { type: "certificates" }>["props"]} media={media} />;
    case "ctaButton":       return <CtaButtonBlock props={block.props as Extract<Block, { type: "ctaButton" }>["props"]} />;
    case "divider":         return <DividerBlock props={block.props as Extract<Block, { type: "divider" }>["props"]} />;
    case "spacer":          return <SpacerBlock props={block.props as Extract<Block, { type: "spacer" }>["props"]} />;
    // productCarousel and html rendered as placeholder (need client component for carousel)
    case "productCarousel": return <ProductCarouselBlock props={block.props as Extract<Block, { type: "productCarousel" }>["props"]} />;
    case "html":            return <div dangerouslySetInnerHTML={{ __html: safeHtml((block.props as { html: string }).html) }} />;
    // Page-level blocks
    case "heroBanner":      return <HeroBannerBlock props={block.props as Extract<Block, { type: "heroBanner" }>["props"]} media={media} />;
    case "productGrid":     return <ProductGridBlock props={block.props as Extract<Block, { type: "productGrid" }>["props"]} />;
    case "categoryGrid":    return <CategoryGridBlock props={block.props as Extract<Block, { type: "categoryGrid" }>["props"]} media={media} />;
    case "collectionCarousel": return <CollectionCarouselBlock props={block.props as Extract<Block, { type: "collectionCarousel" }>["props"]} />;
    case "testimonials":    return <TestimonialsBlock props={block.props as Extract<Block, { type: "testimonials" }>["props"]} media={media} />;
    case "countdownTimer":  return <CountdownTimerBlock props={block.props as Extract<Block, { type: "countdownTimer" }>["props"]} />;
    case "newsletterForm":  return <NewsletterFormBlock props={block.props as Extract<Block, { type: "newsletterForm" }>["props"]} />;
    case "contactForm":     return <ContactFormBlock props={block.props as Extract<Block, { type: "contactForm" }>["props"]} />;
    case "embed":           return <EmbedBlock props={block.props as Extract<Block, { type: "embed" }>["props"]} />;
    default:                return null;
  }
}

// ─── Safe block wrapper ───────────────────────────────────────────────────────

/**
 * Wraps a single block in a React error boundary so one malformed block can never
 * break the whole page. A plain try/catch around JSX does NOT catch errors thrown
 * during React's render phase of child components — only an error boundary
 * (static getDerivedStateFromError / componentDidCatch) can. BlockErrorBoundary is
 * a client component so it can catch render errors during both SSR and hydration.
 */
import { BlockErrorBoundary } from "./BlockErrorBoundary";

function SafeBlock({ block, media }: { block: Block; media: MediaMap }) {
  return (
    <BlockErrorBoundary>
      <SingleBlock block={block} media={media} />
    </BlockErrorBoundary>
  );
}

// ─── Single block dispatcher ──────────────────────────────────────────────────

// ─── Section wrapper ──────────────────────────────────────────────────────────

export function SectionRenderer({ section }: { section: PublicSection }) {
  if (!section.blocks.length) return null;

  return (
    <section
      id={section.anchorSlug ?? undefined}
      className="py-10"
      style={section.bgColor ? { backgroundColor: section.bgColor } : undefined}
      aria-labelledby={section.title ? `section-${section.id}` : undefined}
    >
      <div className={section.layout === "narrow" ? "mx-auto max-w-2xl px-4" : "mx-auto max-w-7xl px-4 sm:px-6"}>
        {section.title && <h2 id={`section-${section.id}`} className="mb-2 font-display text-2xl font-bold text-secondary">{section.title}</h2>}
        {section.subtitle && <p className="mb-6 text-zinc-500">{section.subtitle}</p>}
        <div className="space-y-6">
          {section.blocks.map((block) => (
            <div key={block.id} data-block={block.type} className="min-w-0 [overflow-wrap:anywhere]">
              <SafeBlock block={block} media={section.media} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ─── In-page nav ─────────────────────────────────────────────────────────────

export function SectionNav({ sections }: { sections: PublicSection[] }) {
  const anchored = sections.filter((s) => s.anchorSlug);
  if (anchored.length < 2) return null;
  return (
    <nav className="sticky top-0 z-30 border-b border-zinc-100 bg-white/95 backdrop-blur" aria-label="In-page navigation">
      <div className="mx-auto flex max-w-7xl gap-6 overflow-x-auto px-4 sm:px-6">
        {anchored.map((s) => (
          <a
            key={s.id}
            href={`#${s.anchorSlug}`}
            className="shrink-0 border-b-2 border-transparent py-3 text-sm font-medium text-zinc-600 hover:border-primary hover:text-primary"
          >
            {s.title}
          </a>
        ))}
      </div>
    </nav>
  );
}
