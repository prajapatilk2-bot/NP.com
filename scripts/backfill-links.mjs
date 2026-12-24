#!/usr/bin/env node
/**
 * Backfill script: convert old plain-text link strings to LinkTarget objects.
 *
 * Usage:
   DATABASE_URL=postgres://... node scripts/backfill-links.mjs [--dry-run]
 *
 * What it does:
   - Scans CmsPage blocks for linkUrl fields that are plain strings (e.g. "/products/foo")
   - Scans NavigationMenu items for href fields that are plain strings
   - Scans Banner linkUrl fields that are plain strings
   - Converts each plain string to a LinkTarget object { type: "url", url: "...", newTab: false }
   - Supports --dry-run to preview changes without writing
 *
 * Run as plain Node.js (no dev deps) on the Render container. Do NOT run on production.
 */

import { PrismaClient } from "@prisma/client";

const DRY_RUN = process.argv.includes("--dry-run");

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("ERROR: DATABASE_URL environment variable is required");
  process.exit(1);
}

const prisma = new PrismaClient({
  log: DRY_RUN ? ["warn", "error"] : ["error"],
});

async function main() {
  let converted = 0;

  try {
    // ── 1. CmsPage blocks ──
    const pages = await prisma.cmsPage.findMany({
      select: { id: true, blocks: true },
    });

    for (const page of pages) {
      const blocks = page.blocks;
      if (!blocks || typeof blocks !== "object") continue;
      const blocksArray = Array.isArray(blocks) ? blocks : [];
      let changed = false;

      for (const block of blocksArray) {
        if (!block || typeof block !== "object") continue;
        const props = block.props;
        if (!props || typeof props !== "object") continue;

        // Walk all props looking for linkUrl string fields
        for (const [key, value] of Object.entries(props)) {
          if (key === "linkUrl" && typeof value === "string" && value.trim()) {
            // Already a LinkTarget? Skip.
            try {
              const parsed = JSON.parse(value);
              if (parsed && parsed.type) continue; // already LinkTarget
            } catch { /* not JSON, treat as plain string */ }
            props[key] = { type: "url", url: value.trim(), newTab: false };
            changed = true;
            converted++;
          }
        }
      }

      if (changed && !DRY_RUN) {
        await prisma.cmsPage.update({
          where: { id: page.id },
          data: { blocks: blocksArray },
        });
      }
    }

    // ── 2. NavigationMenu items ──
    const menus = await prisma.navigationMenu.findMany({
      select: { id: true, items: true },
    });

    for (const menu of menus) {
      const items = menu.items;
      if (!items || typeof items !== "object") continue;
      const itemsArray = Array.isArray(items) ? items : [];
      let changed = false;

      for (const item of itemsArray) {
        if (!item || typeof item !== "object") continue;
        const href = item.href;
        if (typeof href === "string" && href.trim()) {
          try {
            const parsed = JSON.parse(href);
            if (parsed && parsed.type) continue; // already LinkTarget
          } catch { /* not JSON */ }
          item.href = { type: "url", url: href.trim(), newTab: false };
          changed = true;
          converted++;
        }
        // Also check children
        if (item.children && Array.isArray(item.children)) {
          for (const child of item.children) {
            if (!child || typeof child !== "object") continue;
            const childHref = child.href;
            if (typeof childHref === "string" && childHref.trim()) {
              try {
                const parsed = JSON.parse(childHref);
                if (parsed && parsed.type) continue;
              } catch { /* not JSON */ }
              child.href = { type: "url", url: childHref.trim(), newTab: false };
              changed = true;
              converted++;
            }
          }
        }
      }

      if (changed && !DRY_RUN) {
        await prisma.navigationMenu.update({
          where: { id: menu.id },
          data: { items: itemsArray },
        });
      }
    }

    // ── 3. Banners ──
    const banners = await prisma.banner.findMany({
      select: { id: true, linkUrl: true },
    });

    for (const banner of banners) {
      const linkUrl = banner.linkUrl;
      if (typeof linkUrl === "string" && linkUrl.trim()) {
        try {
          const parsed = JSON.parse(linkUrl);
          if (parsed && parsed.type) continue; // already LinkTarget
        } catch { /* not JSON */ }
        const newValue = JSON.stringify({ type: "url", url: linkUrl.trim(), newTab: false });
        if (!DRY_RUN) {
          await prisma.banner.update({
            where: { id: banner.id },
            data: { linkUrl: newValue },
          });
        }
        converted++;
      }
    }

    console.log(
      DRY_RUN
        ? `DRY-RUN: would convert ${converted} link strings to LinkTarget objects`
        : `Converted ${converted} link strings to LinkTarget objects`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
