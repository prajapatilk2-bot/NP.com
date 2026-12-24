"use client";

import type { Block, BlockType } from "@nutropact/blocks";
import { type LinkTarget } from "@nutropact/blocks";
import { nanoid } from "nanoid";
import { useState } from "react";
import { FormField, Input, Textarea } from "@/components/ui/FormField";
import { Switch } from "@/components/ui/Switch";
import { RichTextEditor } from "@/components/ui/RichTextEditor";
import { LinkPicker } from "@/components/cms/LinkPicker";
import { MediaField } from "@/components/media/MediaField";

// ─── Media ────────────────────────────────────────────────────────────────────

/** Block props store `{ mediaId, externalUrl }`: mediaId is a Media record id (the Phase 1 media table); externalUrl is the fallback URL. */
type MediaRef = { mediaId?: string; externalUrl?: string };
type MediaFieldProps = Parameters<typeof MediaField>[0];

function BlockMedia({ value, onChange, ...rest }: Omit<MediaFieldProps, "value" | "onChange"> & { value: MediaRef; onChange: (v: MediaRef) => void }) {
  return <MediaField {...rest} value={value} onChange={(v) => onChange({ mediaId: v.mediaId, externalUrl: v.media?.url ?? v.externalUrl })} />;
}

// ─── Default props per type ───────────────────────────────────────────────────

function defaultBlock(type: BlockType): Block {
  const id = nanoid();
  switch (type) {
    case "heading":         return { id, type, props: { text: "New Heading", level: "h2", align: "left" } };
    case "richText":        return { id, type, props: { html: "<p>Enter your content here.</p>" } };
    case "image":           return { id, type, props: { altText: "", width: "full" as const } };
    case "video":           return { id, type, props: { autoplay: false, loop: false, muted: true } };
    case "bannerStrip":     return { id, type, props: { altText: "", height: "auto" } };
    case "imageGrid":       return { id, type, props: { items: [{ altText: "" }], columns: 3, gap: "md" } };
    case "iconFeatures":    return { id, type, props: { items: [{ title: "Feature 1" }], columns: 4, align: "center" } };
    case "twoColumn":       return { id, type, props: { imageLeft: true, reverseOnMobile: false, ratio: "50/50" } };
    case "nutritionTable":  return { id, type, props: { rows: [{ nutrient: "Energy", indent: false }] } };
    case "comparisonTable": return { id, type, props: { columns: [{ label: "Us", isHighlighted: true }, { label: "Them", isHighlighted: false }], rows: [{ feature: "Feature", values: ["✓", "✗"], isHeaderRow: false }] } };
    case "stepsList":       return { id, type, props: { steps: [{ title: "Step 1" }], style: "numbered" } };
    case "accordion":       return { id, type, props: { items: [{ question: "Question?", answer: "Answer.", isOpenByDefault: false }], allowMultiple: false } };
    case "faqList":         return { id, type, props: { items: [{ question: "FAQ question?", answer: "Answer.", isOpenByDefault: false }], allowMultiple: false } };
    case "certificates":    return { id, type, props: { items: [{ name: "Certificate" }], columns: 4 } };
    case "ctaButton":       return { id, type, props: { text: "Shop Now", linkUrl: "/", variant: "primary", size: "md", align: "center", openInNewTab: false } };
    case "productCarousel": return { id, type, props: { productIds: [], autoplay: false, showPrice: true, showRating: true } };
    case "divider":         return { id, type, props: { style: "solid", thickness: 1, margin: "md" } };
    case "spacer":          return { id, type, props: { height: "md" } };
    case "html":            return { id, type, props: { html: "<!-- your HTML here -->", superAdminOnly: true } };
    // Page-level blocks
    case "heroBanner":      return { id, type, props: { heading: "New heading", align: "center", height: "auto" } };
    case "productGrid":     return { id, type, props: { source: "manual", productIds: [] as string[], limit: 12 } } as Block;
    case "categoryGrid":    return { id, type, props: { categoryIds: [] as string[], columns: 3 } };
    case "collectionCarousel": return { id, type, props: { items: [] as string[] } };
    case "testimonials":    return { id, type, props: { items: [{ name: "Customer", text: "Great product." }] } };
    case "countdownTimer":  return { id, type, props: { message: "Offer ends soon" } };
    case "newsletterForm":  return { id, type, props: {} };
    case "contactForm":     return { id, type, props: {} };
    case "embed":           return { id, type, props: { url: "", aspect: "16:9" } };
    default:                return { id, type, props: {} as Record<string, unknown> } as Block;
  }
}

// ─── Individual block prop editors ───────────────────────────────────────────

function HeadingEditor({ props, onChange }: { props: Extract<Block, { type: "heading" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Text"><Input value={props.text} onChange={(e) => onChange({ ...props, text: e.target.value })} /></FormField>
      <div className="flex gap-3">
        <FormField label="Level">
          <select className="input" value={props.level} onChange={(e) => onChange({ ...props, level: e.target.value as typeof props.level })}>
            {["h1","h2","h3","h4"].map((l) => <option key={l}>{l}</option>)}
          </select>
        </FormField>
        <FormField label="Align">
          <select className="input" value={props.align} onChange={(e) => onChange({ ...props, align: e.target.value as typeof props.align })}>
            {["left","center","right"].map((a) => <option key={a}>{a}</option>)}
          </select>
        </FormField>
      </div>
    </div>
  );
}

function RichTextEditorBlock({ props, onChange }: { props: Extract<Block, { type: "richText" }>["props"]; onChange: (p: typeof props) => void }) {
  return <RichTextEditor value={props.html} onChange={(html) => onChange({ ...props, html })} />;
}

function ImageEditor({ props, onChange }: { props: Extract<Block, { type: "image" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <BlockMedia label="Image" value={{ mediaId: props.mediaId, externalUrl: props.externalUrl }} onChange={(v) => onChange({ ...props, ...v })} />
      <FormField label="Alt text"><Input value={props.altText ?? ""} onChange={(e) => onChange({ ...props, altText: e.target.value })} /></FormField>
      <FormField label="Caption"><Input value={props.caption ?? ""} onChange={(e) => onChange({ ...props, caption: e.target.value })} /></FormField>
      <LinkPicker value={props.linkUrl ? { type: "url", url: props.linkUrl, newTab: false } : null} onChange={(v) => onChange({ ...props, linkUrl: v })} />
    </div>
  );
}

function VideoEditor({ props, onChange }: { props: Extract<Block, { type: "video" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <BlockMedia label="Video file (upload)" kind="video" value={{ mediaId: props.mediaId }} onChange={(v) => onChange({ ...props, mediaId: v.mediaId })} hint="Upload an MP4/WebM, or fill in YouTube ID or URL below" />
      <FormField label="YouTube ID"><Input value={props.youtubeId ?? ""} onChange={(e) => onChange({ ...props, youtubeId: e.target.value })} placeholder="dQw4w9WgXcQ" /></FormField>
      <FormField label="Or direct video URL"><Input value={props.url ?? ""} onChange={(e) => onChange({ ...props, url: e.target.value })} placeholder="https://..." /></FormField>
      <BlockMedia label="Poster image" value={{ mediaId: props.posterMediaId, externalUrl: props.posterExternalUrl }} onChange={(v) => onChange({ ...props, posterMediaId: v.mediaId, posterExternalUrl: v.externalUrl })} />
      <div className="flex gap-4">
        <Switch label="Autoplay" checked={props.autoplay} onCheckedChange={(v) => onChange({ ...props, autoplay: v })} />
        <Switch label="Loop" checked={props.loop} onCheckedChange={(v) => onChange({ ...props, loop: v })} />
        <Switch label="Muted" checked={props.muted} onCheckedChange={(v) => onChange({ ...props, muted: v })} />
      </div>
    </div>
  );
}

function BannerStripEditor({ props, onChange }: { props: Extract<Block, { type: "bannerStrip" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <BlockMedia label="Desktop image" value={{ mediaId: props.mediaId, externalUrl: props.externalUrl }} onChange={(v) => onChange({ ...props, mediaId: v.mediaId, externalUrl: v.externalUrl })} />
      <BlockMedia label="Tablet image (optional, 768–1023px)" hint="Falls back to the desktop image" value={{ mediaId: props.tabletMediaId, externalUrl: props.tabletExternalUrl }} onChange={(v) => onChange({ ...props, tabletMediaId: v.mediaId, tabletExternalUrl: v.externalUrl })} />
      <BlockMedia label="Mobile image (optional, <768px)" hint="Falls back to the tablet image, then the desktop image" value={{ mediaId: props.mobileMediaId, externalUrl: props.mobileExternalUrl }} onChange={(v) => onChange({ ...props, mobileMediaId: v.mediaId, mobileExternalUrl: v.externalUrl })} />
      <FormField label="Alt text"><Input value={props.altText ?? ""} onChange={(e) => onChange({ ...props, altText: e.target.value })} /></FormField>
      <LinkPicker value={props.linkUrl ? { type: "url", url: props.linkUrl, newTab: false } : null} onChange={(v) => onChange({ ...props, linkUrl: v })} />
      <FormField label="Overlay text"><Input value={props.overlayText ?? ""} onChange={(e) => onChange({ ...props, overlayText: e.target.value })} /></FormField>
    </div>
  );
}

function IconFeaturesEditor({ props, onChange }: { props: Extract<Block, { type: "iconFeatures" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <div className="flex gap-3">
        <FormField label="Columns">
          <Input type="number" min={2} max={6} value={props.columns} onChange={(e) => onChange({ ...props, columns: Number(e.target.value) })} />
        </FormField>
        <FormField label="Align">
          <select className="input" value={props.align} onChange={(e) => onChange({ ...props, align: e.target.value as typeof props.align })}>
            <option>left</option><option>center</option>
          </select>
        </FormField>
      </div>
      {props.items.map((item, i) => (
        <div key={i} className="rounded-lg border border-zinc-200 p-3 space-y-2">
          <FormField label={`Item ${i + 1} title`}><Input value={item.title} onChange={(e) => { const items = [...props.items]; items[i] = { ...item, title: e.target.value }; onChange({ ...props, items }); }} /></FormField>
          <FormField label="Description"><Input value={item.description ?? ""} onChange={(e) => { const items = [...props.items]; items[i] = { ...item, description: e.target.value }; onChange({ ...props, items }); }} /></FormField>
          <BlockMedia label="Icon image" value={{ mediaId: item.iconMediaId, externalUrl: item.iconExternalUrl }} onChange={(v) => { const items = [...props.items]; items[i] = { ...item, iconMediaId: v.mediaId, iconExternalUrl: v.externalUrl, iconEmoji: undefined }; onChange({ ...props, items }); }} hint="Or type an emoji below" />
          <FormField label="Icon emoji"><Input value={item.iconEmoji ?? ""} onChange={(e) => { const items = [...props.items]; items[i] = { ...item, iconEmoji: e.target.value || undefined }; onChange({ ...props, items }); }} placeholder="🌟" /></FormField>
          <button type="button" className="text-xs text-red-500" onClick={() => { const items = props.items.filter((_, idx) => idx !== i); onChange({ ...props, items }); }}>Remove</button>
        </div>
      ))}
      <button type="button" className="btn-secondary text-sm" onClick={() => onChange({ ...props, items: [...props.items, { title: "New feature" }] })}>+ Add item</button>
    </div>
  );
}

function NutritionTableEditor({ props, onChange }: { props: Extract<Block, { type: "nutritionTable" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <div className="flex gap-3">
        <FormField label="Serving size"><Input value={props.servingSize ?? ""} onChange={(e) => onChange({ ...props, servingSize: e.target.value })} placeholder="30g" /></FormField>
        <FormField label="Servings per pack"><Input value={props.servingsPerPack ?? ""} onChange={(e) => onChange({ ...props, servingsPerPack: e.target.value })} /></FormField>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="bg-zinc-50"><th className="p-2 text-left">Nutrient</th><th className="p-2">Per 100g</th><th className="p-2">Per serving</th><th className="p-2">Unit</th><th /></tr></thead>
          <tbody>
            {props.rows.map((row, i) => (
              <tr key={i} className="border-b border-zinc-100">
                <td className="p-1"><Input value={row.nutrient} onChange={(e) => { const rows = [...props.rows]; rows[i] = { ...row, nutrient: e.target.value }; onChange({ ...props, rows }); }} /></td>
                <td className="p-1"><Input value={row.per100g ?? ""} onChange={(e) => { const rows = [...props.rows]; rows[i] = { ...row, per100g: e.target.value }; onChange({ ...props, rows }); }} /></td>
                <td className="p-1"><Input value={row.perServing ?? ""} onChange={(e) => { const rows = [...props.rows]; rows[i] = { ...row, perServing: e.target.value }; onChange({ ...props, rows }); }} /></td>
                <td className="p-1"><Input value={row.unit ?? ""} onChange={(e) => { const rows = [...props.rows]; rows[i] = { ...row, unit: e.target.value }; onChange({ ...props, rows }); }} /></td>
                <td className="p-1"><button type="button" className="text-red-400 text-xs" onClick={() => onChange({ ...props, rows: props.rows.filter((_, idx) => idx !== i) })}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn-secondary text-sm" onClick={() => onChange({ ...props, rows: [...props.rows, { nutrient: "", indent: false }] })}>+ Add row</button>
      <FormField label="Disclaimer"><Textarea value={props.disclaimer ?? ""} onChange={(e) => onChange({ ...props, disclaimer: e.target.value })} rows={2} /></FormField>
    </div>
  );
}

function StepsListEditor({ props, onChange }: { props: Extract<Block, { type: "stepsList" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Style">
        <select className="input" value={props.style} onChange={(e) => onChange({ ...props, style: e.target.value as typeof props.style })}>
          <option value="numbered">Numbered</option><option value="icons">Icons</option><option value="compact">Compact</option>
        </select>
      </FormField>
      {props.steps.map((step, i) => (
        <div key={i} className="rounded-lg border border-zinc-200 p-3 space-y-2">
          <FormField label={`Step ${i + 1}`}><Input value={step.title} onChange={(e) => { const steps = [...props.steps]; steps[i] = { ...step, title: e.target.value }; onChange({ ...props, steps }); }} /></FormField>
          <FormField label="Description"><Textarea value={step.description ?? ""} onChange={(e) => { const steps = [...props.steps]; steps[i] = { ...step, description: e.target.value }; onChange({ ...props, steps }); }} rows={2} /></FormField>
          <BlockMedia label="Step image" value={{ mediaId: step.mediaId, externalUrl: step.externalUrl }} onChange={(v) => { const steps = [...props.steps]; steps[i] = { ...step, mediaId: v.mediaId, externalUrl: v.externalUrl }; onChange({ ...props, steps }); }} />
          <button type="button" className="text-xs text-red-500" onClick={() => onChange({ ...props, steps: props.steps.filter((_, idx) => idx !== i) })}>Remove</button>
        </div>
      ))}
      <button type="button" className="btn-secondary text-sm" onClick={() => onChange({ ...props, steps: [...props.steps, { title: `Step ${props.steps.length + 1}` }] })}>+ Add step</button>
    </div>
  );
}

function AccordionEditor({ props, onChange }: { props: Extract<Block, { type: "accordion" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <Switch label="Allow multiple open" checked={props.allowMultiple} onCheckedChange={(v) => onChange({ ...props, allowMultiple: v })} />
      {props.items.map((item, i) => (
        <div key={i} className="rounded-lg border border-zinc-200 p-3 space-y-2">
          <FormField label="Question"><Input value={item.question} onChange={(e) => { const items = [...props.items]; items[i] = { ...item, question: e.target.value }; onChange({ ...props, items }); }} /></FormField>
          <FormField label="Answer"><Textarea value={item.answer} onChange={(e) => { const items = [...props.items]; items[i] = { ...item, answer: e.target.value }; onChange({ ...props, items }); }} rows={3} /></FormField>
          <button type="button" className="text-xs text-red-500" onClick={() => onChange({ ...props, items: props.items.filter((_, idx) => idx !== i) })}>Remove</button>
        </div>
      ))}
      <button type="button" className="btn-secondary text-sm" onClick={() => onChange({ ...props, items: [...props.items, { question: "New question?", answer: "", isOpenByDefault: false }] })}>+ Add item</button>
    </div>
  );
}

function CtaButtonEditor({ props, onChange }: { props: Extract<Block, { type: "ctaButton" }>["props"]; onChange: (p: typeof props) => void }) {
  const [linkTarget, setLinkTarget] = useState<LinkTarget | null>(typeof props.linkUrl === "string" ? { type: "url", url: props.linkUrl, newTab: props.openInNewTab } : (props.linkUrl as LinkTarget));
  const [newTab, setNewTab] = useState(props.openInNewTab);

  return (
    <div className="space-y-3">
      <FormField label="Button text"><Input value={props.text} onChange={(e) => onChange({ ...props, text: e.target.value })} /></FormField>
      <LinkPicker value={linkTarget} onChange={(v) => {
        if (v?.type === "url") {
          onChange({ ...props, linkUrl: v as { type: "url"; url: string; newTab: boolean }, openInNewTab: v.newTab ?? false });
        } else if (v) {
          onChange({ ...props, linkUrl: v });
        }
        setLinkTarget(v);
        setNewTab((v as LinkTarget & { newTab?: boolean })?.newTab ?? false);
      }} />
      <div className="flex gap-3">
        <FormField label="Variant">
          <select className="input" value={props.variant} onChange={(e) => onChange({ ...props, variant: e.target.value as typeof props.variant })}>
            {["primary","secondary","outline","ghost"].map((v) => <option key={v}>{v}</option>)}
          </select>
        </FormField>
        <FormField label="Size">
          <select className="input" value={props.size} onChange={(e) => onChange({ ...props, size: e.target.value as typeof props.size })}>
            {["sm","md","lg"].map((v) => <option key={v}>{v}</option>)}
          </select>
        </FormField>
        <FormField label="Align">
          <select className="input" value={props.align} onChange={(e) => onChange({ ...props, align: e.target.value as typeof props.align })}>
            {["left","center","right"].map((v) => <option key={v}>{v}</option>)}
          </select>
        </FormField>
      </div>
      <Switch label="Open in new tab" checked={props.openInNewTab} onCheckedChange={(v) => onChange({ ...props, openInNewTab: v })} />
    </div>
  );
}

function HtmlEditor({ props, onChange }: { props: Extract<Block, { type: "html" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <FormField label="Raw HTML">
      <Textarea value={props.html} onChange={(e) => onChange({ ...props, html: e.target.value })} rows={8} className="font-mono text-xs" />
    </FormField>
  );
}

function SpacerEditor({ props, onChange }: { props: Extract<Block, { type: "spacer" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <FormField label="Height">
      <select className="input" value={props.height} onChange={(e) => onChange({ ...props, height: e.target.value as typeof props.height })}>
        {["xs","sm","md","lg","xl","2xl"].map((h) => <option key={h}>{h}</option>)}
      </select>
    </FormField>
  );
}

function DividerEditor({ props, onChange }: { props: Extract<Block, { type: "divider" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="flex gap-3">
      <FormField label="Style">
        <select className="input" value={props.style} onChange={(e) => onChange({ ...props, style: e.target.value as typeof props.style })}>
          {["solid","dashed","dotted","none"].map((s) => <option key={s}>{s}</option>)}
        </select>
      </FormField>
      <FormField label="Margin">
        <select className="input" value={props.margin} onChange={(e) => onChange({ ...props, margin: e.target.value as typeof props.margin })}>
          {["none","sm","md","lg"].map((m) => <option key={m}>{m}</option>)}
        </select>
      </FormField>
    </div>
  );
}

function TwoColumnEditor({ props, onChange }: { props: Extract<Block, { type: "twoColumn" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Ratio">
        <select className="input" value={props.ratio} onChange={(e) => onChange({ ...props, ratio: e.target.value as typeof props.ratio })}>
          {["50/50","60/40","40/60","33/67","67/33"].map((r) => <option key={r}>{r}</option>)}
        </select>
      </FormField>
      <div className="flex gap-4">
        <Switch label="Image on left" checked={props.imageLeft} onCheckedChange={(v) => onChange({ ...props, imageLeft: v })} />
        <Switch label="Reverse on mobile" checked={props.reverseOnMobile} onCheckedChange={(v) => onChange({ ...props, reverseOnMobile: v })} />
      </div>
      <FormField label="Left column HTML"><Textarea value={props.leftHtml ?? ""} onChange={(e) => onChange({ ...props, leftHtml: e.target.value })} rows={3} /></FormField>
      <FormField label="Right column HTML"><Textarea value={props.rightHtml ?? ""} onChange={(e) => onChange({ ...props, rightHtml: e.target.value })} rows={3} /></FormField>
      <BlockMedia label="Left image" value={{ mediaId: props.leftMediaId, externalUrl: props.leftExternalUrl }} onChange={(v) => onChange({ ...props, leftMediaId: v.mediaId, leftExternalUrl: v.externalUrl })} />
      <BlockMedia label="Right image" value={{ mediaId: props.rightMediaId, externalUrl: props.rightExternalUrl }} onChange={(v) => onChange({ ...props, rightMediaId: v.mediaId, rightExternalUrl: v.externalUrl })} />
    </div>
  );
}

function ComparisonTableEditor({ props, onChange }: { props: Extract<Block, { type: "comparisonTable" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Title"><Input value={props.title ?? ""} onChange={(e) => onChange({ ...props, title: e.target.value })} /></FormField>
      <p className="text-xs text-zinc-500">Columns: {props.columns.map((c) => c.label).join(", ")}</p>
      <p className="text-xs text-zinc-400">Full comparison table editing is available in a future update. Add rows and columns via JSON for now.</p>
    </div>
  );
}

function ProductCarouselEditor({ props, onChange }: { props: Extract<Block, { type: "productCarousel" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Title"><Input value={props.title ?? ""} onChange={(e) => onChange({ ...props, title: e.target.value })} /></FormField>
      <FormField label="Product IDs (comma separated)">
        <Textarea value={props.productIds.join(", ")} onChange={(e) => onChange({ ...props, productIds: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} rows={2} />
      </FormField>
      <div className="flex gap-4">
        <Switch label="Autoplay" checked={props.autoplay} onCheckedChange={(v) => onChange({ ...props, autoplay: v })} />
        <Switch label="Show price" checked={props.showPrice} onCheckedChange={(v) => onChange({ ...props, showPrice: v })} />
        <Switch label="Show rating" checked={props.showRating} onCheckedChange={(v) => onChange({ ...props, showRating: v })} />
      </div>
    </div>
  );
}

function CertificatesEditor({ props, onChange }: { props: Extract<Block, { type: "certificates" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Columns"><Input type="number" min={2} max={8} value={props.columns} onChange={(e) => onChange({ ...props, columns: Number(e.target.value) })} /></FormField>
      {props.items.map((item, i) => (
        <div key={i} className="rounded-lg border border-zinc-200 p-3 space-y-2">
          <FormField label="Name"><Input value={item.name} onChange={(e) => { const items = [...props.items]; items[i] = { ...item, name: e.target.value }; onChange({ ...props, items }); }} /></FormField>
          <BlockMedia label="Image" value={{ mediaId: item.mediaId, externalUrl: item.externalUrl }} onChange={(v) => { const items = [...props.items]; items[i] = { ...item, mediaId: v.mediaId, externalUrl: v.externalUrl }; onChange({ ...props, items }); }} />
          <button type="button" className="text-xs text-red-500" onClick={() => onChange({ ...props, items: props.items.filter((_, idx) => idx !== i) })}>Remove</button>
        </div>
      ))}
      <button type="button" className="btn-secondary text-sm" onClick={() => onChange({ ...props, items: [...props.items, { name: "Certificate" }] })}>+ Add certificate</button>
    </div>
  );
}

function ImageGridEditor({ props, onChange }: { props: Extract<Block, { type: "imageGrid" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Columns"><Input type="number" min={1} max={6} value={props.columns} onChange={(e) => onChange({ ...props, columns: Number(e.target.value) })} /></FormField>
      {props.items.map((item, i) => (
        <div key={i} className="rounded-lg border border-zinc-200 p-3 space-y-2">
          <BlockMedia label={`Image ${i + 1}`} value={{ mediaId: item.mediaId, externalUrl: item.externalUrl }} onChange={(v) => { const items = [...props.items]; items[i] = { ...item, mediaId: v.mediaId, externalUrl: v.externalUrl }; onChange({ ...props, items }); }} />
          <FormField label="Alt text"><Input value={item.altText ?? ""} onChange={(e) => { const items = [...props.items]; items[i] = { ...item, altText: e.target.value }; onChange({ ...props, items }); }} /></FormField>
          <button type="button" className="text-xs text-red-500" onClick={() => onChange({ ...props, items: props.items.filter((_, idx) => idx !== i) })}>Remove</button>
        </div>
      ))}
      <button type="button" className="btn-secondary text-sm" onClick={() => onChange({ ...props, items: [...props.items, { altText: "" }] })}>+ Add image</button>
    </div>
  );
}

// ─── Main dispatcher ──────────────────────────────────────────────────────────

export function BlockEditor({ block, onChange }: { block: Block; onChange: (b: Block) => void }) {
  const wrap = (props: unknown) => onChange({ ...block, props } as Block);

  switch (block.type) {
    case "heading":	return <HeadingEditor props={block.props as Extract<Block, { type: "heading" }>["props"]} onChange={wrap} />;
    case "richText":        return <RichTextEditorBlock props={block.props as Extract<Block, { type: "richText" }>["props"]} onChange={wrap} />;
    case "image":	return <ImageEditor props={block.props as Extract<Block, { type: "image" }>["props"]} onChange={wrap} />;
    case "video":	return <VideoEditor props={block.props as Extract<Block, { type: "video" }>["props"]} onChange={wrap} />;
    case "bannerStrip":	return <BannerStripEditor props={block.props as Extract<Block, { type: "bannerStrip" }>["props"]} onChange={wrap} />;
    case "imageGrid":	return <ImageGridEditor props={block.props as Extract<Block, { type: "imageGrid" }>["props"]} onChange={wrap} />;
    case "iconFeatures":	return <IconFeaturesEditor props={block.props as Extract<Block, { type: "iconFeatures" }>["props"]} onChange={wrap} />;
    case "twoColumn":	return <TwoColumnEditor props={block.props as Extract<Block, { type: "twoColumn" }>["props"]} onChange={wrap} />;
    case "nutritionTable":	return <NutritionTableEditor props={block.props as Extract<Block, { type: "nutritionTable" }>["props"]} onChange={wrap} />;
    case "comparisonTable":	return <ComparisonTableEditor props={block.props as Extract<Block, { type: "comparisonTable" }>["props"]} onChange={wrap} />;
    case "stepsList":	return <StepsListEditor props={block.props as Extract<Block, { type: "stepsList" }>["props"]} onChange={wrap} />;
    case "accordion":	return <AccordionEditor props={block.props as Extract<Block, { type: "accordion" }>["props"]} onChange={wrap} />;
    case "faqList":	return <AccordionEditor props={block.props as Extract<Block, { type: "faqList" }>["props"]} onChange={wrap} />;
    case "certificates":	return <CertificatesEditor props={block.props as Extract<Block, { type: "certificates" }>["props"]} onChange={wrap} />;
    case "ctaButton":	return <CtaButtonEditor props={block.props as Extract<Block, { type: "ctaButton" }>["props"]} onChange={wrap} />;
    case "productCarousel":	return <ProductCarouselEditor props={block.props as Extract<Block, { type: "productCarousel" }>["props"]} onChange={wrap} />;
    case "divider":	return <DividerEditor props={block.props as Extract<Block, { type: "divider" }>["props"]} onChange={wrap} />;
    case "spacer":	return <SpacerEditor props={block.props as Extract<Block, { type: "spacer" }>["props"]} onChange={wrap} />;
    case "html":	return <HtmlEditor props={block.props as Extract<Block, { type: "html" }>["props"]} onChange={wrap} />;
    // Page-level blocks
    case "heroBanner":	return <HeroBannerEditor props={block.props as Extract<Block, { type: "heroBanner" }>["props"]} onChange={wrap} />;
    case "productGrid":	return <ProductGridEditor props={block.props as Extract<Block, { type: "productGrid" }>["props"]} onChange={wrap} />;
    case "categoryGrid":	return <CategoryGridEditor props={block.props as Extract<Block, { type: "categoryGrid" }>["props"]} onChange={wrap} />;
    case "collectionCarousel":	return <CollectionCarouselEditor props={block.props as Extract<Block, { type: "collectionCarousel" }>["props"]} onChange={wrap} />;
    case "testimonials":	return <TestimonialsEditor props={block.props as Extract<Block, { type: "testimonials" }>["props"]} onChange={wrap} />;
    case "countdownTimer":	return <CountdownTimerEditor props={block.props as Extract<Block, { type: "countdownTimer" }>["props"]} onChange={wrap} />;
    case "newsletterForm":	return <NewsletterFormEditor props={block.props as Extract<Block, { type: "newsletterForm" }>["props"]} onChange={wrap} />;
    case "contactForm":	return <ContactFormEditor props={block.props as Extract<Block, { type: "contactForm" }>["props"]} onChange={wrap} />;
    case "embed":	return <EmbedEditor props={block.props as Extract<Block, { type: "embed" }>["props"]} onChange={wrap} />;
    default:                return <p className="text-sm text-zinc-400">No editor for this block type.</p>;
  }
}

export { defaultBlock };

// ─── Page-level block editors ─────────────────────────────────────────────────

function HeroBannerEditor({ props, onChange }: { props: Extract<Block, { type: "heroBanner" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Heading"><Input value={props.heading ?? ""} onChange={(e) => onChange({ ...props, heading: e.target.value })} /></FormField>
      <FormField label="Subheading"><Input value={props.subheading ?? ""} onChange={(e) => onChange({ ...props, subheading: e.target.value })} /></FormField>
      <BlockMedia label="Desktop image" value={{ mediaId: props.mediaId, externalUrl: props.externalUrl }} onChange={(v) => onChange({ ...props, mediaId: v.mediaId, externalUrl: v.externalUrl })} />
      <BlockMedia label="Mobile image" value={{ mediaId: props.mediaMobile, externalUrl: undefined }} onChange={(v) => onChange({ ...props, mediaMobile: v.mediaId })} />
      <BlockMedia label="Tablet image" value={{ mediaId: props.mediaTablet, externalUrl: undefined }} onChange={(v) => onChange({ ...props, mediaTablet: v.mediaId })} />
      <FormField label="CTA text"><Input value={props.ctaText ?? ""} onChange={(e) => onChange({ ...props, ctaText: e.target.value })} /></FormField>
      <LinkPicker value={props.linkUrl ? { type: "url", url: props.linkUrl, newTab: false } : null} onChange={(v) => onChange({ ...props, linkUrl: v })} />
      <div className="flex gap-3">
        <FormField label="Align"><select className="input" value={props.align} onChange={(e) => onChange({ ...props, align: e.target.value as typeof props.align })}>{["left","center","right"].map((a) => <option key={a}>{a}</option>)}</select></FormField>
        <FormField label="Height"><select className="input" value={props.height} onChange={(e) => onChange({ ...props, height: e.target.value as typeof props.height })}>{["sm","md","lg","auto"].map((h) => <option key={h}>{h}</option>)}</select></FormField>
      </div>
      <FormField label="Overlay color"><Input value={props.overlayColor ?? ""} onChange={(e) => onChange({ ...props, overlayColor: e.target.value })} /></FormField>
    </div>
  );
}

function ProductGridEditor({ props, onChange }: { props: Extract<Block, { type: "productGrid" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Title"><Input value={props.title ?? ""} onChange={(e) => onChange({ ...props, title: e.target.value })} /></FormField>
      <div className="flex gap-3">
        <FormField label="Source"><select className="input" value={props.source} onChange={(e) => onChange({ ...props, source: e.target.value as typeof props.source })}><option value="manual">Manual picks</option><option value="rules">Rules</option></select></FormField>
        <FormField label="Limit"><Input type="number" min={1} max={100} value={props.limit} onChange={(e) => onChange({ ...props, limit: Number(e.target.value) })} /></FormField>
      </div>
      {props.source === "manual" && (
        <FormField label="Product IDs (comma separated)"><Textarea value={props.productIds.join(", ")} onChange={(e) => onChange({ ...props, productIds: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} rows={2} /></FormField>
      )}
      {props.source === "rules" && (
        <div className="space-y-2">
          <FormField label="Rule"><select className="input" value={props.rule ?? "best-sellers"} onChange={(e) => onChange({ ...props, rule: e.target.value as typeof props.rule })}><option value="best-sellers">Best sellers</option><option value="new-arrivals">New arrivals</option><option value="featured">Featured</option></select></FormField>
          <FormField label="Category"><Input value={props.category ?? ""} onChange={(e) => onChange({ ...props, category: e.target.value })} /></FormField>
          <FormField label="Tag"><Input value={props.tag ?? ""} onChange={(e) => onChange({ ...props, tag: e.target.value })} /></FormField>
          <div className="flex gap-3">
            <FormField label="Min price (paise)"><Input type="number" min={0} value={props.priceMin ?? ""} onChange={(e) => onChange({ ...props, priceMin: e.target.value ? Number(e.target.value) : undefined })} /></FormField>
            <FormField label="Max price (paise)"><Input type="number" min={0} value={props.priceMax ?? ""} onChange={(e) => onChange({ ...props, priceMax: e.target.value ? Number(e.target.value) : undefined })} /></FormField>
          </div>
          <FormField label="Sort"><select className="input" value={props.sort} onChange={(e) => onChange({ ...props, sort: e.target.value as typeof props.sort })}><option value="featured">Featured</option><option value="price-asc">Price low→high</option><option value="price-desc">Price high→low</option><option value="name-asc">Name A→Z</option></select></FormField>
        </div>
      )}
    </div>
  );
}

function CategoryGridEditor({ props, onChange }: { props: Extract<Block, { type: "categoryGrid" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Title"><Input value={props.title ?? ""} onChange={(e) => onChange({ ...props, title: e.target.value })} /></FormField>
      <FormField label="Category IDs (comma separated)"><Textarea value={props.categoryIds.join(", ")} onChange={(e) => onChange({ ...props, categoryIds: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} rows={2} /></FormField>
      <FormField label="Columns"><Input type="number" min={2} max={6} value={props.columns} onChange={(e) => onChange({ ...props, columns: Number(e.target.value) })} /></FormField>
    </div>
  );
}

function CollectionCarouselEditor({ props, onChange }: { props: Extract<Block, { type: "collectionCarousel" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Title"><Input value={props.title ?? ""} onChange={(e) => onChange({ ...props, title: e.target.value })} /></FormField>
      <FormField label="Collection ID"><Input value={props.collectionId ?? ""} onChange={(e) => onChange({ ...props, collectionId: e.target.value })} placeholder="Set in Phase 3c" /></FormField>
      <p className="text-xs text-zinc-400">Collection carousel is a placeholder until Phase 3c (collections).</p>
    </div>
  );
}

function TestimonialsEditor({ props, onChange }: { props: Extract<Block, { type: "testimonials" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Title"><Input value={props.title ?? ""} onChange={(e) => onChange({ ...props, title: e.target.value })} /></FormField>
      {props.items.map((item, i) => (
        <div key={i} className="rounded-lg border border-zinc-200 p-3 space-y-2">
          <FormField label={`Item ${i + 1} name`}><Input value={item.name} onChange={(e) => { const items = [...props.items]; items[i] = { ...item, name: e.target.value }; onChange({ ...props, items }); }} /></FormField>
          <FormField label="Role"><Input value={item.role ?? ""} onChange={(e) => { const items = [...props.items]; items[i] = { ...item, role: e.target.value || undefined }; onChange({ ...props, items }); }} /></FormField>
          <FormField label="Rating (1-5)"><Input type="number" min={1} max={5} value={item.rating ?? ""} onChange={(e) => { const items = [...props.items]; items[i] = { ...item, rating: e.target.value ? Number(e.target.value) : undefined }; onChange({ ...props, items }); }} /></FormField>
          <FormField label="Text"><Textarea value={item.text} onChange={(e) => { const items = [...props.items]; items[i] = { ...item, text: e.target.value }; onChange({ ...props, items }); }} rows={2} /></FormField>
          <BlockMedia label="Photo" value={{ mediaId: item.mediaId, externalUrl: undefined }} onChange={(v) => { const items = [...props.items]; items[i] = { ...item, mediaId: v.mediaId }; onChange({ ...props, items }); }} />
          <button type="button" className="text-xs text-red-500" onClick={() => onChange({ ...props, items: props.items.filter((_, idx) => idx !== i) })}>Remove</button>
        </div>
      ))}
      <button type="button" className="btn-secondary text-sm" onClick={() => onChange({ ...props, items: [...props.items, { name: "", text: "" }] })}>+ Add testimonial</button>
    </div>
  );
}

function CountdownTimerEditor({ props, onChange }: { props: Extract<Block, { type: "countdownTimer" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Title"><Input value={props.title ?? ""} onChange={(e) => onChange({ ...props, title: e.target.value })} /></FormField>
      <FormField label="Ends at (ISO)"><Input type="datetime-local" value={props.endsAt ?? ""} onChange={(e) => onChange({ ...props, endsAt: e.target.value || undefined })} /></FormField>
      <FormField label="Message"><Input value={props.message ?? ""} onChange={(e) => onChange({ ...props, message: e.target.value })} /></FormField>
    </div>
  );
}

function NewsletterFormEditor({ props, onChange }: { props: Extract<Block, { type: "newsletterForm" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Title"><Input value={props.title ?? ""} onChange={(e) => onChange({ ...props, title: e.target.value })} /></FormField>
      <FormField label="Description"><Input value={props.description ?? ""} onChange={(e) => onChange({ ...props, description: e.target.value })} /></FormField>
      <FormField label="Success message"><Input value={props.successMessage ?? ""} onChange={(e) => onChange({ ...props, successMessage: e.target.value })} /></FormField>
      <p className="text-xs text-zinc-400">Posts to the public newsletter endpoint (rate-limited).</p>
    </div>
  );
}

function ContactFormEditor({ props, onChange }: { props: Extract<Block, { type: "contactForm" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="Title"><Input value={props.title ?? ""} onChange={(e) => onChange({ ...props, title: e.target.value })} /></FormField>
      <FormField label="Description"><Input value={props.description ?? ""} onChange={(e) => onChange({ ...props, description: e.target.value })} /></FormField>
      <FormField label="Success message"><Input value={props.successMessage ?? ""} onChange={(e) => onChange({ ...props, successMessage: e.target.value })} /></FormField>
      <p className="text-xs text-zinc-400">Posts to the public contact endpoint (rate-limited, stored and visible in admin).</p>
    </div>
  );
}

function EmbedEditor({ props, onChange }: { props: Extract<Block, { type: "embed" }>["props"]; onChange: (p: typeof props) => void }) {
  return (
    <div className="space-y-3">
      <FormField label="URL (YouTube, Vimeo, Google Maps)"><Input value={props.url ?? ""} onChange={(e) => onChange({ ...props, url: e.target.value })} /></FormField>
      <FormField label="Aspect ratio"><select className="input" value={props.aspect} onChange={(e) => onChange({ ...props, aspect: e.target.value as typeof props.aspect })}><option value="16:9">16:9</option><option value="4:3">4:3</option><option value="21:9">21:9</option><option value="auto">Auto</option></select></FormField>
      <p className="text-xs text-zinc-400">Only youtube.com, vimeo.com and maps.google.com hosts are allowed.</p>
    </div>
  );
}
