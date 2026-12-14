import type { Block } from "@nutropact/blocks";
import sanitizeHtml from "sanitize-html";
import type { PublicSection } from "@/lib/api/product-sections";

// ─── Individual block renderers ───────────────────────────────────────────────

function HeadingBlock({ props }: { props: Extract<Block, { type: "heading" }>["props"] }) {
  const Tag = props.level ?? "h2";
  const align = props.align === "center" ? "text-center" : props.align === "right" ? "text-right" : "text-left";
  return <Tag className={`font-display font-bold text-secondary ${align}`} style={props.color ? { color: props.color } : undefined}>{props.text}</Tag>;
}

function RichTextBlock({ props }: { props: Extract<Block, { type: "richText" }>["props"] }) {
  const safe = sanitizeHtml(props.html, { allowedTags: sanitizeHtml.defaults.allowedTags.concat(["h2", "h3", "h4"]) });
  return <div className="prose prose-zinc max-w-none" dangerouslySetInnerHTML={{ __html: safe }} />;
}

function ImageBlock({ props }: { props: Extract<Block, { type: "image" }>["props"] }) {
  const src = props.externalUrl;
  if (!src) return null;
  const widthClass = props.width === "narrow" ? "max-w-sm mx-auto" : props.width === "normal" ? "max-w-2xl mx-auto" : props.width === "wide" ? "max-w-5xl mx-auto" : "w-full";
  const img = <img src={src} alt={props.altText ?? ""} className={`${widthClass} h-auto rounded-xl`} loading="lazy" />;
  if (props.linkUrl) return <a href={props.linkUrl}>{img}</a>;
  return img;
}

function VideoBlock({ props }: { props: Extract<Block, { type: "video" }>["props"] }) {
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
  if (props.url) {
    return (
      <video src={props.url} className="w-full rounded-xl" controls autoPlay={props.autoplay} loop={props.loop} muted={props.muted} playsInline poster={props.posterExternalUrl}>
        Your browser does not support the video tag.
      </video>
    );
  }
  return null;
}

function BannerStripBlock({ props }: { props: Extract<Block, { type: "bannerStrip" }>["props"] }) {
  const src = props.externalUrl;
  if (!src) return null;
  const heights = { sm: "h-32", md: "h-64", lg: "h-96", auto: "h-auto" };
  const heightClass = heights[props.height ?? "auto"];
  const inner = (
    <div className={`relative w-full overflow-hidden ${heightClass}`}>
      <img src={src} alt={props.altText ?? ""} className="w-full h-full object-cover" loading="lazy" />
      {props.overlayText && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-2xl font-bold text-white drop-shadow-lg">{props.overlayText}</span>
        </div>
      )}
    </div>
  );
  if (props.linkUrl) return <a href={props.linkUrl} className="block">{inner}</a>;
  return inner;
}

function ImageGridBlock({ props }: { props: Extract<Block, { type: "imageGrid" }>["props"] }) {
  const gaps = { none: "gap-0", sm: "gap-2", md: "gap-4", lg: "gap-6" };
  return (
    <div className={`grid ${gaps[props.gap ?? "md"]}`} style={{ gridTemplateColumns: `repeat(${props.columns}, minmax(0, 1fr))` }}>
      {props.items.map((item, i) => {
        if (!item.externalUrl) return null;
        const img = <img key={i} src={item.externalUrl} alt={item.altText ?? ""} className="h-auto w-full rounded-lg object-cover" loading="lazy" />;
        return item.linkUrl ? <a key={i} href={item.linkUrl}>{img}</a> : img;
      })}
    </div>
  );
}

function IconFeaturesBlock({ props }: { props: Extract<Block, { type: "iconFeatures" }>["props"] }) {
  const align = props.align === "center" ? "items-center text-center" : "items-start";
  return (
    <div className={`grid gap-6`} style={{ gridTemplateColumns: `repeat(${props.columns}, minmax(0, 1fr))` }}>
      {props.items.map((item, i) => (
        <div key={i} className={`flex flex-col gap-3 ${align}`}>
          {(item.iconExternalUrl || item.iconEmoji) && (
            item.iconEmoji
              ? <span className="text-4xl">{item.iconEmoji}</span>
              : <img src={item.iconExternalUrl} alt="" className="h-12 w-12 object-contain" loading="lazy" />
          )}
          <h3 className="font-semibold text-secondary">{item.title}</h3>
          {item.description && <p className="text-sm text-zinc-600">{item.description}</p>}
        </div>
      ))}
    </div>
  );
}

function TwoColumnBlock({ props }: { props: Extract<Block, { type: "twoColumn" }>["props"] }) {
  const ratioMap: Record<string, [string, string]> = {
    "50/50": ["w-1/2", "w-1/2"], "60/40": ["w-3/5", "w-2/5"], "40/60": ["w-2/5", "w-3/5"],
    "33/67": ["w-1/3", "w-2/3"], "67/33": ["w-2/3", "w-1/3"],
  };
  const [lClass, rClass] = ratioMap[props.ratio ?? "50/50"] ?? ["w-1/2", "w-1/2"];

  const imgSide = props.imageLeft ? (
    props.leftExternalUrl ? <img src={props.leftExternalUrl} alt="" className="h-auto w-full rounded-xl" loading="lazy" /> : null
  ) : (
    props.rightExternalUrl ? <img src={props.rightExternalUrl} alt="" className="h-auto w-full rounded-xl" loading="lazy" /> : null
  );
  const textSide = props.imageLeft
    ? (props.rightHtml ? <div className="prose prose-zinc max-w-none" dangerouslySetInnerHTML={{ __html: sanitizeHtml(props.rightHtml) }} /> : null)
    : (props.leftHtml ? <div className="prose prose-zinc max-w-none" dangerouslySetInnerHTML={{ __html: sanitizeHtml(props.leftHtml) }} /> : null);

  const left = props.imageLeft ? imgSide : textSide;
  const right = props.imageLeft ? textSide : imgSide;

  return (
    <div className={`flex flex-wrap gap-8 ${props.reverseOnMobile ? "flex-col-reverse md:flex-row" : "flex-col md:flex-row"}`}>
      <div className={`${lClass} min-w-0`}>{left}</div>
      <div className={`${rClass} min-w-0`}>{right}</div>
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
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr>
            <th className="p-3 text-left" />
            {props.columns.map((col, i) => (
              <th key={i} className={`p-3 text-center font-semibold ${col.isHighlighted ? "bg-primary text-white rounded-t-lg" : "text-zinc-700"}`}>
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

function StepsListBlock({ props }: { props: Extract<Block, { type: "stepsList" }>["props"] }) {
  return (
    <ol className="space-y-6">
      {props.steps.map((step, i) => (
        <li key={i} className="flex gap-4">
          {props.style === "numbered" && (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-white">
              {i + 1}
            </span>
          )}
          {step.externalUrl && props.style === "icons" && (
            <img src={step.externalUrl} alt="" className="h-8 w-8 shrink-0 object-contain" />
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

function CertificatesBlock({ props }: { props: Extract<Block, { type: "certificates" }>["props"] }) {
  return (
    <div className={`grid gap-4`} style={{ gridTemplateColumns: `repeat(${props.columns}, minmax(0, 1fr))` }}>
      {props.items.map((item, i) => (
        <div key={i} className="flex flex-col items-center gap-2 text-center">
          {item.externalUrl && <img src={item.externalUrl} alt={item.name} className="h-16 w-16 object-contain" loading="lazy" />}
          <p className="text-xs font-medium text-zinc-700">{item.name}</p>
          {item.description && <p className="text-xs text-zinc-500">{item.description}</p>}
        </div>
      ))}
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
        href={props.linkUrl}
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

// ─── Single block dispatcher ──────────────────────────────────────────────────

function SingleBlock({ block }: { block: Block }) {
  switch (block.type) {
    case "heading":         return <HeadingBlock props={block.props} />;
    case "richText":        return <RichTextBlock props={block.props} />;
    case "image":           return <ImageBlock props={block.props} />;
    case "video":           return <VideoBlock props={block.props} />;
    case "bannerStrip":     return <BannerStripBlock props={block.props} />;
    case "imageGrid":       return <ImageGridBlock props={block.props} />;
    case "iconFeatures":    return <IconFeaturesBlock props={block.props} />;
    case "twoColumn":       return <TwoColumnBlock props={block.props} />;
    case "nutritionTable":  return <NutritionTableBlock props={block.props} />;
    case "comparisonTable": return <ComparisonTableBlock props={block.props} />;
    case "stepsList":       return <StepsListBlock props={block.props} />;
    case "accordion":
    case "faqList":         return <AccordionBlock props={block.props} />;
    case "certificates":    return <CertificatesBlock props={block.props} />;
    case "ctaButton":       return <CtaButtonBlock props={block.props} />;
    case "divider":         return <DividerBlock props={block.props} />;
    case "spacer":          return <SpacerBlock props={block.props} />;
    // productCarousel and html rendered as placeholder (need client component for carousel)
    case "productCarousel": return <div className="rounded-xl bg-zinc-50 p-6 text-center text-sm text-zinc-400">Product carousel ({block.props.productIds.length} items)</div>;
    case "html":            return <div dangerouslySetInnerHTML={{ __html: block.props.html }} />;
    default:                return null;
  }
}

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
            <SingleBlock key={block.id} block={block} />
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
