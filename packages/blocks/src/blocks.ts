import { z } from "zod";

// ─── Shared primitives ────────────────────────────────────────────────────────

const VisibleOn = z.object({
  mobile: z.boolean().default(true),
  tablet: z.boolean().default(true),
  desktop: z.boolean().default(true),
});

// Every block has id, type, optional visibleOn
const BaseBlock = z.object({
  id: z.string(),
  visibleOn: VisibleOn.optional(),
});

// ─── Block prop schemas ───────────────────────────────────────────────────────

const HeadingProps = z.object({
  text: z.string(),
  level: z.enum(["h1", "h2", "h3", "h4"]).default("h2"),
  align: z.enum(["left", "center", "right"]).default("left"),
  color: z.string().optional(),
});

const RichTextProps = z.object({
  html: z.string(),
});

const ImageProps = z.object({
  mediaId: z.string().optional(),
  externalUrl: z.string().optional(),
  altText: z.string().optional(),
  caption: z.string().optional(),
  linkUrl: z.string().optional(),
  width: z.enum(["full", "wide", "normal", "narrow"]).default("full"),
});

const VideoProps = z.object({
  mediaId: z.string().optional(),
  youtubeId: z.string().optional(),
  url: z.string().optional(),
  posterMediaId: z.string().optional(),
  posterExternalUrl: z.string().optional(),
  autoplay: z.boolean().default(false),
  loop: z.boolean().default(false),
  muted: z.boolean().default(true),
});

const BannerStripProps = z.object({
  mediaId: z.string().optional(),
  mobileMediaId: z.string().optional(),
  tabletMediaId: z.string().optional(),
  externalUrl: z.string().optional(),
  mobileExternalUrl: z.string().optional(),
  tabletExternalUrl: z.string().optional(),
  altText: z.string().optional(),
  linkUrl: z.string().optional(),
  overlayText: z.string().optional(),
  overlayColor: z.string().optional(),
  height: z.enum(["sm", "md", "lg", "auto"]).default("auto"),
});

const ImageGridItem = z.object({
  mediaId: z.string().optional(),
  externalUrl: z.string().optional(),
  altText: z.string().optional(),
  caption: z.string().optional(),
  linkUrl: z.string().optional(),
});

const ImageGridProps = z.object({
  items: z.array(ImageGridItem).min(1).max(12),
  columns: z.number().int().min(1).max(6).default(3),
  gap: z.enum(["none", "sm", "md", "lg"]).default("md"),
});

const IconFeatureItem = z.object({
  iconMediaId: z.string().optional(),
  iconExternalUrl: z.string().optional(),
  iconEmoji: z.string().optional(),
  title: z.string(),
  description: z.string().optional(),
  linkUrl: z.string().optional(),
});

const IconFeaturesProps = z.object({
  items: z.array(IconFeatureItem).min(1).max(16),
  columns: z.number().int().min(2).max(6).default(4),
  align: z.enum(["left", "center"]).default("center"),
});

const TwoColumnProps = z.object({
  leftHtml: z.string().optional(),
  rightHtml: z.string().optional(),
  leftMediaId: z.string().optional(),
  leftExternalUrl: z.string().optional(),
  rightMediaId: z.string().optional(),
  rightExternalUrl: z.string().optional(),
  imageLeft: z.boolean().default(true),
  reverseOnMobile: z.boolean().default(false),
  ratio: z.enum(["50/50", "60/40", "40/60", "33/67", "67/33"]).default("50/50"),
});

const NutritionRow = z.object({
  nutrient: z.string(),
  per100g: z.string().optional(),
  perServing: z.string().optional(),
  unit: z.string().optional(),
  indent: z.boolean().default(false),
});

const NutritionTableProps = z.object({
  servingSize: z.string().optional(),
  servingsPerPack: z.string().optional(),
  rows: z.array(NutritionRow).min(1),
  disclaimer: z.string().optional(),
});

const ComparisonColumn = z.object({
  label: z.string(),
  isHighlighted: z.boolean().default(false),
  badgeText: z.string().optional(),
});

const ComparisonRow = z.object({
  feature: z.string(),
  values: z.array(z.string()),
  isHeaderRow: z.boolean().default(false),
});

const ComparisonTableProps = z.object({
  columns: z.array(ComparisonColumn).min(2).max(6),
  rows: z.array(ComparisonRow).min(1),
  title: z.string().optional(),
});

const StepItem = z.object({
  title: z.string(),
  description: z.string().optional(),
  mediaId: z.string().optional(),
  externalUrl: z.string().optional(),
});

const StepsListProps = z.object({
  steps: z.array(StepItem).min(1).max(20),
  style: z.enum(["numbered", "icons", "compact"]).default("numbered"),
});

const AccordionItem = z.object({
  question: z.string(),
  answer: z.string(),
  isOpenByDefault: z.boolean().default(false),
});

const AccordionProps = z.object({
  items: z.array(AccordionItem).min(1),
  allowMultiple: z.boolean().default(false),
});

// alias for FAQ
const FaqListProps = AccordionProps;

const CertificateItem = z.object({
  mediaId: z.string().optional(),
  externalUrl: z.string().optional(),
  name: z.string(),
  description: z.string().optional(),
  linkUrl: z.string().optional(),
});

const CertificatesProps = z.object({
  items: z.array(CertificateItem).min(1).max(20),
  columns: z.number().int().min(2).max(8).default(4),
});

const CtaButtonProps = z.object({
  text: z.string(),
  linkUrl: z.string(),
  variant: z.enum(["primary", "secondary", "outline", "ghost"]).default("primary"),
  size: z.enum(["sm", "md", "lg"]).default("md"),
  align: z.enum(["left", "center", "right"]).default("center"),
  openInNewTab: z.boolean().default(false),
});

const ProductCarouselProps = z.object({
  title: z.string().optional(),
  productIds: z.array(z.string()).min(1).max(20),
  autoplay: z.boolean().default(false),
  showPrice: z.boolean().default(true),
  showRating: z.boolean().default(true),
});

const DividerProps = z.object({
  style: z.enum(["solid", "dashed", "dotted", "none"]).default("solid"),
  color: z.string().optional(),
  thickness: z.number().int().min(1).max(8).default(1),
  margin: z.enum(["none", "sm", "md", "lg"]).default("md"),
});

const SpacerProps = z.object({
  height: z.enum(["xs", "sm", "md", "lg", "xl", "2xl"]).default("md"),
});

const HtmlProps = z.object({
  html: z.string(),
  superAdminOnly: z.literal(true).default(true),
});

// ─── Discriminated union of all blocks ───────────────────────────────────────

export const BlockSchema = z.discriminatedUnion("type", [
  BaseBlock.extend({ type: z.literal("heading"), props: HeadingProps }),
  BaseBlock.extend({ type: z.literal("richText"), props: RichTextProps }),
  BaseBlock.extend({ type: z.literal("image"), props: ImageProps }),
  BaseBlock.extend({ type: z.literal("video"), props: VideoProps }),
  BaseBlock.extend({ type: z.literal("bannerStrip"), props: BannerStripProps }),
  BaseBlock.extend({ type: z.literal("imageGrid"), props: ImageGridProps }),
  BaseBlock.extend({ type: z.literal("iconFeatures"), props: IconFeaturesProps }),
  BaseBlock.extend({ type: z.literal("twoColumn"), props: TwoColumnProps }),
  BaseBlock.extend({ type: z.literal("nutritionTable"), props: NutritionTableProps }),
  BaseBlock.extend({ type: z.literal("comparisonTable"), props: ComparisonTableProps }),
  BaseBlock.extend({ type: z.literal("stepsList"), props: StepsListProps }),
  BaseBlock.extend({ type: z.literal("accordion"), props: AccordionProps }),
  BaseBlock.extend({ type: z.literal("faqList"), props: FaqListProps }),
  BaseBlock.extend({ type: z.literal("certificates"), props: CertificatesProps }),
  BaseBlock.extend({ type: z.literal("ctaButton"), props: CtaButtonProps }),
  BaseBlock.extend({ type: z.literal("productCarousel"), props: ProductCarouselProps }),
  BaseBlock.extend({ type: z.literal("divider"), props: DividerProps }),
  BaseBlock.extend({ type: z.literal("spacer"), props: SpacerProps }),
  BaseBlock.extend({ type: z.literal("html"), props: HtmlProps }),
]);

export type Block = z.infer<typeof BlockSchema>;
export type BlockType = Block["type"];

export const BlocksArraySchema = z.array(BlockSchema);

// ─── Section schemas ──────────────────────────────────────────────────────────

export const SectionVisibleOnSchema = z.object({
  mobile: z.boolean().default(true),
  tablet: z.boolean().default(true),
  desktop: z.boolean().default(true),
});

export type SectionVisibleOn = z.infer<typeof SectionVisibleOnSchema>;

// ─── Helpers ──────────────────────────────────────────────────────────────────

export const BLOCK_TYPES: BlockType[] = [
  "heading", "richText", "image", "video", "bannerStrip", "imageGrid",
  "iconFeatures", "twoColumn", "nutritionTable", "comparisonTable",
  "stepsList", "accordion", "faqList", "certificates", "ctaButton",
  "productCarousel", "divider", "spacer", "html",
];

export const SUPER_ADMIN_BLOCK_TYPES: BlockType[] = ["html"];

export function validateBlocks(raw: unknown): Block[] {
  return BlocksArraySchema.parse(raw);
}

export function validateBlocksSafe(raw: unknown): { success: true; data: Block[] } | { success: false; error: z.ZodError } {
  const result = BlocksArraySchema.safeParse(raw);
  if (result.success) return { success: true, data: result.data };
  return { success: false, error: result.error };
}
