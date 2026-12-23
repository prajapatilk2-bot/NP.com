"use client";

import { type BlockType, BLOCK_TYPES, KNOWN_BLOCK_TYPES } from "@nutropact/blocks";
import {
  AlignLeft, ChevronDown, Columns2, FileCode, FileQuestion, GripVertical,
  Grid, Gauge, Heading2, Image, ImageIcon, LayoutList, List, Mail, MessageSquare,
  MessageSquareQuote, Minus, Package, ShieldCheck, Sparkles, Space, Star, Table, Trophy, Video, FileText,
} from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";

const BLOCK_META: Record<string, { label: string; icon: React.ElementType; group: string }> = {
  heading:         { label: "Heading",           icon: Heading2,     group: "Text" },
  richText:        { label: "Rich Text",          icon: AlignLeft,    group: "Text" },
  image:           { label: "Image",              icon: Image,        group: "Media" },
  video:           { label: "Video",              icon: Video,        group: "Media" },
  bannerStrip:     { label: "Banner Strip",       icon: ImageIcon,    group: "Media" },
  imageGrid:       { label: "Image Grid",         icon: LayoutList,   group: "Media" },
  iconFeatures:    { label: "Icon Features",      icon: Star,         group: "Content" },
  twoColumn:       { label: "Two Column",         icon: Columns2,     group: "Content" },
  nutritionTable:  { label: "Nutrition Table",    icon: Table,        group: "Data" },
  comparisonTable: { label: "Comparison Table",   icon: Trophy,       group: "Data" },
  stepsList:       { label: "Steps / How-to-use", icon: List,         group: "Content" },
  accordion:       { label: "Accordion",          icon: ChevronDown,  group: "Content" },
  faqList:         { label: "FAQ List",           icon: FileQuestion, group: "Content" },
  certificates:    { label: "Certificates",       icon: ShieldCheck,  group: "Content" },
  ctaButton:       { label: "CTA Button",         icon: Sparkles,     group: "Actions" },
  productCarousel: { label: "Product Carousel",   icon: Package,      group: "Actions" },
  heroBanner:      { label: "Hero Banner",        icon: LayoutList,   group: "Content" },
  productGrid:     { label: "Product Grid",       icon: Package,      group: "Content" },
  categoryGrid:    { label: "Category Grid",      icon: Grid,         group: "Content" },
  collectionCarousel: { label: "Collection Carousel", icon: LayoutList, group: "Content" },
  testimonials:    { label: "Testimonials",       icon: MessageSquareQuote, group: "Content" },
  countdownTimer:  { label: "Countdown Timer",    icon: Gauge,        group: "Content" },
  newsletterForm:  { label: "Newsletter Signup",  icon: Mail,         group: "Actions" },
  contactForm:     { label: "Contact Form",       icon: FileText,     group: "Actions" },
  embed:           { label: "Embed (Video/Map)",  icon: Video,        group: "Media" },
  divider:         { label: "Divider",            icon: Minus,        group: "Layout" },
  spacer:          { label: "Spacer",             icon: Space,        group: "Layout" },
  html:            { label: "HTML (super-admin)", icon: FileCode,     group: "Advanced" },
};

const GROUPS = ["Text", "Media", "Content", "Data", "Actions", "Layout", "Advanced"];

export function BlockTypeMenu({ onSelect }: { onSelect: (type: BlockType) => void }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-lg border border-dashed border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-600 hover:border-primary hover:text-primary"
      >
        <GripVertical className="h-4 w-4" /> Add block
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-2 w-72 rounded-xl border border-zinc-200 bg-white p-2 shadow-xl">
          {GROUPS.map((group) => {
            const types = BLOCK_TYPES.filter((t) => (KNOWN_BLOCK_TYPES as readonly string[]).includes(t) && BLOCK_META[t as keyof typeof BLOCK_META]!.group === group);
            if (!types.length) return null;
            return (
              <div key={group} className="mb-2">
                <p className="mb-1 px-2 text-xs font-semibold uppercase tracking-widest text-zinc-400">{group}</p>
                {types.map((type) => {
                  const { label, icon: Icon } = BLOCK_META[type as keyof typeof BLOCK_META]!;
                  return (
                    <button
                      key={type}
                      type="button"
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100"
                      onClick={() => { onSelect(type); setOpen(false); }}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-zinc-400" />
                      {label}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export { BLOCK_META };
