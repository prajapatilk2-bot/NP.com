#!/usr/bin/env tsx
// One-off backfill: copy each CmsPage's `sections` JSON into the new `blocks` column
// where it is valid against the block schema (packages/blocks). Idempotent.
//
//   DATABASE_URL=postgresql://nutropact:change-me@localhost:5432/nutropact \
//     npx tsx scripts/backfill-cms-pages.ts [--dry-run]
//
// With --dry-run nothing is written; the script reports pages that cannot be converted.
//
// Render shell (run in the API container AFTER `prisma migrate deploy` has run):
//
//   DATABASE_URL="$DATABASE_URL" npx tsx scripts/backfill-cms-pages.ts --dry-run   # preview
//   DATABASE_URL="$DATABASE_URL" npx tsx scripts/backfill-cms-pages.ts              # apply
//
// The old `sections` column is intentionally NOT removed in this PR.
import { PrismaClient } from "@nutropact/database";
import { BlocksArraySchema, type Block } from "@nutropact/blocks";

const dryRun = process.argv.includes("--dry-run");
const prisma = new PrismaClient();

function convertible(sections: unknown): sections is Block[] {
  const result = BlocksArraySchema.safeParse(sections);
  return result.success;
}

async function main() {
  const pages = await prisma.cmsPage.findMany({
    select: { id: true, slug: true, title: true, sections: true, blocks: true, status: true, isPublished: true },
    orderBy: { updatedAt: "desc" },
  });

  let converted = 0;
  let already = 0;
  const cannot: Array<{ id: string; slug: string; title: string; reason: string }> = [];

  for (const page of pages) {
    // Already backfilled (blocks non-empty) -> skip.
    const blocksVal = page.blocks as unknown;
    const hasBlocks = Array.isArray(blocksVal) && (blocksVal as unknown[]).length > 0;
    if (hasBlocks) { already++; continue; }

    const sections = page.sections as unknown;
    if (!Array.isArray(sections) || sections.length === 0) {
      // Empty or missing sections: nothing to convert; treat as already done (empty blocks).
      if (!dryRun) {
        await prisma.cmsPage.update({ where: { id: page.id }, data: { blocks: [] } });
      }
      already++;
      continue;
    }

    if (convertible(sections)) {
      if (!dryRun) {
        await prisma.cmsPage.update({
          where: { id: page.id },
          data: { blocks: sections, version: 1 },
        });
      }
      converted++;
    } else {
      cannot.push({ id: page.id, slug: page.slug, title: page.title, reason: "sections JSON is not a valid block array" });
    }
  }

  await prisma.$disconnect();

  console.log(`CmsPage backfill ${dryRun ? "(dry-run)" : ""}`);
  console.log(`  total pages : ${pages.length}`);
  console.log(`  converted   : ${converted}`);
  console.log(`  already/empty: ${already}`);
  if (cannot.length) {
    console.log(`  cannot convert: ${cannot.length}`);
    for (const c of cannot) {
      console.log(`    - ${c.slug} "${c.title}" (${c.id}): ${c.reason}`);
    }
    process.exitCode = 0;
  } else {
    console.log("  all pages converted or empty");
  }
}

void main().catch((e) => {
  console.error("backfill failed:", e);
  process.exitCode = 1;
});
