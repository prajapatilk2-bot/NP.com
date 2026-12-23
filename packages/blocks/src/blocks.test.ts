import { describe, expect, it } from "vitest";
import {
  BlockSchema,
  BlocksArraySchema,
  SectionVisibleOnSchema,
  validateBlocks,
  validateBlocksSafe,
} from "./blocks";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function valid(block: object) {
  return { id: "test-id", ...block };
}

function parse(block: object) {
  return BlockSchema.parse(valid(block));
}

function rejects(block: object) {
  expect(() => BlockSchema.parse(valid(block))).toThrow();
}

// ─── Individual block types ───────────────────────────────────────────────────

describe("heading block", () => {
  it("parses minimal props", () => {
    const b = parse({ type: "heading", props: { text: "Hello" } });
    expect(b.type).toBe("heading");
    expect(b.props.level).toBe("h2");
    expect(b.props.align).toBe("left");
  });

  it("rejects invalid level", () => {
    rejects({ type: "heading", props: { text: "X", level: "h5" } });
  });
});

describe("richText block", () => {
  it("parses html prop", () => {
    const b = parse({ type: "richText", props: { html: "<p>Test</p>" } });
    expect(b.type).toBe("richText");
    expect(b.props.html).toBe("<p>Test</p>");
  });

  it("rejects missing html", () => {
    rejects({ type: "richText", props: {} });
  });
});

describe("image block", () => {
  it("parses with defaults", () => {
    const b = parse({ type: "image", props: {} });
    expect(b.props.width).toBe("full");
  });

  it("accepts externalUrl", () => {
    const b = parse({ type: "image", props: { externalUrl: "https://cdn.example.com/img.jpg" } });
    expect(b.props.externalUrl).toBe("https://cdn.example.com/img.jpg");
  });
});

describe("video block", () => {
  it("parses with defaults", () => {
    const b = parse({ type: "video", props: {} });
    expect(b.props.muted).toBe(true);
    expect(b.props.autoplay).toBe(false);
    expect(b.props.loop).toBe(false);
  });
});

describe("bannerStrip tablet image", () => {
  it("accepts tablet media id and url alongside desktop and mobile", () => {
    const b = parse({ type: "bannerStrip", props: { mediaId: "d", tabletMediaId: "t", mobileMediaId: "m", tabletExternalUrl: "https://x/t.jpg" } });
    expect(b.type === "bannerStrip" && b.props.tabletMediaId).toBe("t");
    expect(b.type === "bannerStrip" && b.props.tabletExternalUrl).toBe("https://x/t.jpg");
  });

  it("treats tabletMediaId as a media reference (collected and rewritten with its tabletExternalUrl sibling)", async () => {
    const { collectMediaRefs, mapMediaRefs } = await import("./media-refs");
    const blocks = [{ id: "a", type: "bannerStrip", props: { tabletMediaId: "t", tabletExternalUrl: "https://x/t.jpg" } }];
    expect([...collectMediaRefs(blocks)]).toEqual(["t"]);
    let seenUrl: string | undefined;
    const out = mapMediaRefs(blocks, (id, url) => { seenUrl = url; return `new_${id}`; });
    expect(seenUrl).toBe("https://x/t.jpg");
    expect((out[0]!.props as { tabletMediaId: string }).tabletMediaId).toBe("new_t");
  });
});

describe("bannerStrip block", () => {
  it("parses with defaults", () => {
    const b = parse({ type: "bannerStrip", props: {} });
    expect(b.props.height).toBe("auto");
  });
});

describe("imageGrid block", () => {
  it("parses minimal item", () => {
    const b = parse({ type: "imageGrid", props: { items: [{ altText: "img" }] } });
    expect(b.props.columns).toBe(3);
  });

  it("rejects empty items", () => {
    rejects({ type: "imageGrid", props: { items: [] } });
  });
});

describe("iconFeatures block", () => {
  it("parses item with title", () => {
    const b = parse({ type: "iconFeatures", props: { items: [{ title: "Fast" }] } });
    expect(b.props.align).toBe("center");
  });

  it("rejects empty items", () => {
    rejects({ type: "iconFeatures", props: { items: [] } });
  });
});

describe("twoColumn block", () => {
  it("parses with defaults", () => {
    const b = parse({ type: "twoColumn", props: {} });
    expect(b.props.ratio).toBe("50/50");
    expect(b.props.imageLeft).toBe(true);
  });
});

describe("nutritionTable block", () => {
  it("parses rows", () => {
    const b = parse({ type: "nutritionTable", props: { rows: [{ nutrient: "Energy" }] } });
    expect(b.props.rows[0]?.nutrient).toBe("Energy");
    expect(b.props.rows[0]?.indent).toBe(false);
  });

  it("rejects empty rows", () => {
    rejects({ type: "nutritionTable", props: { rows: [] } });
  });
});

describe("comparisonTable block", () => {
  it("parses columns and rows", () => {
    const b = parse({
      type: "comparisonTable",
      props: {
        columns: [{ label: "Us" }, { label: "Them" }],
        rows: [{ feature: "Protein", values: ["25g", "15g"] }],
      },
    });
    expect(b.props.columns).toHaveLength(2);
    expect(b.props.rows[0]?.isHeaderRow).toBe(false);
  });

  it("rejects fewer than 2 columns", () => {
    rejects({
      type: "comparisonTable",
      props: { columns: [{ label: "Only" }], rows: [{ feature: "F", values: ["v"] }] },
    });
  });
});

describe("stepsList block", () => {
  it("parses steps", () => {
    const b = parse({ type: "stepsList", props: { steps: [{ title: "Mix" }] } });
    expect(b.props.style).toBe("numbered");
  });

  it("rejects empty steps", () => {
    rejects({ type: "stepsList", props: { steps: [] } });
  });
});

describe("accordion block", () => {
  it("parses items", () => {
    const b = parse({
      type: "accordion",
      props: { items: [{ question: "Q?", answer: "A." }] },
    });
    expect(b.props.allowMultiple).toBe(false);
    expect(b.props.items[0]?.isOpenByDefault).toBe(false);
  });
});

describe("faqList block", () => {
  it("is structurally identical to accordion", () => {
    const b = parse({
      type: "faqList",
      props: { items: [{ question: "FAQ?", answer: "Yes." }] },
    });
    expect(b.type).toBe("faqList");
  });
});

describe("certificates block", () => {
  it("parses items", () => {
    const b = parse({ type: "certificates", props: { items: [{ name: "ISO 9001" }] } });
    expect(b.props.columns).toBe(4);
  });
});

describe("ctaButton block", () => {
  it("parses required fields", () => {
    const b = parse({ type: "ctaButton", props: { text: "Buy Now", linkUrl: "/shop" } });
    expect(b.props.variant).toBe("primary");
    expect(b.props.size).toBe("md");
    expect(b.props.align).toBe("center");
  });

  it("rejects missing linkUrl", () => {
    rejects({ type: "ctaButton", props: { text: "Buy" } });
  });
});

describe("productCarousel block", () => {
  it("parses product IDs", () => {
    const b = parse({ type: "productCarousel", props: { productIds: ["id1", "id2"] } });
    expect(b.props.showPrice).toBe(true);
  });

  it("rejects empty productIds", () => {
    rejects({ type: "productCarousel", props: { productIds: [] } });
  });
});

describe("divider block", () => {
  it("parses with defaults", () => {
    const b = parse({ type: "divider", props: {} });
    expect(b.props.style).toBe("solid");
    expect(b.props.thickness).toBe(1);
    expect(b.props.margin).toBe("md");
  });
});

describe("spacer block", () => {
  it("parses with default height", () => {
    const b = parse({ type: "spacer", props: {} });
    expect(b.props.height).toBe("md");
  });

  it("rejects invalid height", () => {
    rejects({ type: "spacer", props: { height: "giant" } });
  });
});

describe("html block", () => {
  it("parses html", () => {
    const b = parse({ type: "html", props: { html: "<div>ok</div>" } });
    expect(b.props.superAdminOnly).toBe(true);
  });
});

// ─── Block array helpers ──────────────────────────────────────────────────────

describe("validateBlocks", () => {
  it("returns typed array for valid input", () => {
    const blocks = validateBlocks([
      { id: "a", type: "heading", props: { text: "Title" } },
      { id: "b", type: "spacer", props: {} },
    ]);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.type).toBe("heading");
  });

  it("accepts unknown block types (forward compatibility)", () => {
    const blocks = validateBlocks([{ id: "x", type: "unknown", props: { foo: "bar" } }]);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe("unknown");
    expect(blocks[0].props).toEqual({ foo: "bar" });
  });
});

describe("validateBlocksSafe", () => {
  it("returns success:true for valid blocks", () => {
    const result = validateBlocksSafe([{ id: "a", type: "richText", props: { html: "<p>ok</p>" } }]);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data[0]?.type).toBe("richText");
  });

  it("returns success:true for unknown block types (forward compatibility)", () => {
    const result = validateBlocksSafe([{ id: "x", type: "badtype", props: { foo: "bar" } }]);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data[0]?.type).toBe("badtype");
      expect(result.data[0]?.props).toEqual({ foo: "bar" });
    }
  });
});

// ─── visibleOn per-block ──────────────────────────────────────────────────────

describe("block visibleOn", () => {
  it("accepts per-block visibleOn", () => {
    const b = parse({
      type: "heading",
      props: { text: "Mobile only" },
      visibleOn: { mobile: true, tablet: false, desktop: false },
    });
    expect(b.visibleOn?.desktop).toBe(false);
  });

  it("omits visibleOn when not provided", () => {
    const b = parse({ type: "spacer", props: {} });
    expect(b.visibleOn).toBeUndefined();
  });
});

// ─── SectionVisibleOnSchema ───────────────────────────────────────────────────

describe("SectionVisibleOnSchema", () => {
  it("defaults all to true", () => {
    const v = SectionVisibleOnSchema.parse({});
    expect(v).toEqual({ mobile: true, tablet: true, desktop: true });
  });

  it("accepts explicit false", () => {
    const v = SectionVisibleOnSchema.parse({ mobile: false });
    expect(v.mobile).toBe(false);
    expect(v.desktop).toBe(true);
  });
});

// ─── XSS in richText / html blocks ───────────────────────────────────────────

describe("XSS: schema accepts any string (sanitization is at API layer)", () => {
  const xssPayload = '<script>alert("xss")</script><img onerror="alert(1)" src="x">';

  it("richText block stores html as-is (sanitize in service)", () => {
    const b = parse({ type: "richText", props: { html: xssPayload } });
    // Schema accepts the value — API service sanitizes before persisting
    expect(b.props.html).toBe(xssPayload);
  });

  it("html block stores html as-is (sanitize in service)", () => {
    const b = parse({ type: "html", props: { html: xssPayload } });
    expect(b.props.html).toBe(xssPayload);
  });
});

// ─── BlocksArraySchema: mixed valid array ────────────────────────────────────

describe("BlocksArraySchema", () => {
  it("parses a realistic section of blocks", () => {
    const blocks = BlocksArraySchema.parse([
      { id: "1", type: "heading", props: { text: "How to Use" } },
      { id: "2", type: "richText", props: { html: "<p>Directions for use.</p>" } },
      { id: "3", type: "nutritionTable", props: { rows: [{ nutrient: "Protein", per100g: "80g", perServing: "24g", unit: "g" }] } },
      { id: "4", type: "stepsList", props: { steps: [{ title: "Mix 1 scoop" }, { title: "Shake well" }] } },
      { id: "5", type: "divider", props: {} },
      { id: "6", type: "spacer", props: { height: "lg" } },
    ]);
    expect(blocks).toHaveLength(6);
  });

  it("accepts unknown block types (forward compatibility)", () => {
    const blocks = BlocksArraySchema.parse([
      { id: "1", type: "heading", props: { text: "Good" } },
      { id: "2", type: "nope", props: { foo: "bar" } },
    ]);
    expect(blocks).toHaveLength(2);
    expect(blocks[1].type).toBe("nope");
    expect(blocks[1].props).toEqual({ foo: "bar" });
  });
});

// ─── Page-level blocks ───────────────────────────────────────────────────────

describe("heroBanner block", () => {
  it("parses minimal props", () => {
    const b = parse({ type: "heroBanner", props: {} });
    expect(b.type).toBe("heroBanner");
    expect(b.props.align).toBe("center");
    expect(b.props.height).toBe("auto");
  });

  it("parses full props", () => {
    const b = parse({ type: "heroBanner", props: { heading: "Black Friday", subheading: "Up to 50% off", ctaText: "Shop now", linkUrl: "/shop", align: "left", height: "lg" } });
    expect(b.props.heading).toBe("Black Friday");
    expect(b.props.align).toBe("left");
  });
});

describe("productGrid block", () => {
  it("parses manual source with product ids", () => {
    const b = parse({ type: "productGrid", props: { source: "manual", productIds: ["p1", "p2"], limit: 6 } });
    expect(b.props.source).toBe("manual");
    expect(b.props.limit).toBe(6);
  });

  it("parses rules source", () => {
    const b = parse({ type: "productGrid", props: { source: "rules", rule: "best-sellers", category: "protein", priceMin: 500, priceMax: 2000, sort: "price-asc" } });
    expect(b.props.source).toBe("rules");
    expect(b.props.rule).toBe("best-sellers");
  });

  it("rejects limit above 100", () => {
    rejects({ type: "productGrid", props: { limit: 101 } });
  });

  it("rejects invalid sort", () => {
    rejects({ type: "productGrid", props: { sort: "random" as any } });
  });
});

describe("categoryGrid block", () => {
  it("parses category ids", () => {
    const b = parse({ type: "categoryGrid", props: { categoryIds: ["c1", "c2"], columns: 4 } });
    expect(b.props.columns).toBe(4);
  });

  it("rejects more than 20 category ids", () => {
    rejects({ type: "categoryGrid", props: { categoryIds: Array.from({ length: 21 }, (_, i) => `c${i}`) } });
  });
});

describe("collectionCarousel block", () => {
  it("parses as placeholder", () => {
    const b = parse({ type: "collectionCarousel", props: {} });
    expect(b.type).toBe("collectionCarousel");
    expect(b.props.items).toEqual([]);
  });
});

describe("testimonials block", () => {
  it("parses testimonial items", () => {
    const b = parse({ type: "testimonials", props: { items: [{ name: "Ravi K.", rating: 5, text: "Great protein." }] } });
    expect(b.props.items[0]?.rating).toBe(5);
  });

  it("rejects rating out of range", () => {
    rejects({ type: "testimonials", props: { items: [{ name: "Ravi", rating: 6, text: "x" }] } });
  });

  it("rejects more than 20 items", () => {
    rejects({ type: "testimonials", props: { items: Array.from({ length: 21 }, (_, i) => ({ name: `P${i}`, text: "t" })) } });
  });
});

describe("countdownTimer block", () => {
  it("parses endsAt", () => {
    const b = parse({ type: "countdownTimer", props: { endsAt: "2026-12-31T23:59:59+05:30", message: "Sale ends soon" } });
    expect(b.props.message).toBe("Sale ends soon");
  });
});

describe("newsletterForm block", () => {
  it("parses with defaults", () => {
    const b = parse({ type: "newsletterForm", props: {} });
    expect(b.type).toBe("newsletterForm");
  });
});

describe("contactForm block", () => {
  it("parses with defaults", () => {
    const b = parse({ type: "contactForm", props: {} });
    expect(b.type).toBe("contactForm");
  });
});

describe("embed block", () => {
  it("accepts allow-listed hosts over https", () => {
    const b = parse({ type: "embed", props: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", aspect: "16:9" } });
    expect(b.props.aspect).toBe("16:9");
  });

  it("accepts https vimeo and google maps", () => {
    const b = parse({ type: "embed", props: { url: "https://player.vimeo.com/video/123456789" } });
    expect(b.props.url).toBe("https://player.vimeo.com/video/123456789");
  });

  it("rejects http (https only)", () => {
    rejects({ type: "embed", props: { url: "http://www.youtube.com/watch?v=dQw4w9WgXcQ" } });
  });

  it("rejects non-allow-listed host even over https", () => {
    rejects({ type: "embed", props: { url: "https://evil.example.com/x" } });
  });

  it("rejects non-URL", () => {
    rejects({ type: "embed", props: { url: "not-a-url" } });
  });

  it("rejects javascript URL", () => {
    rejects({ type: "embed", props: { url: "javascript:alert(1)" } });
  });
});
