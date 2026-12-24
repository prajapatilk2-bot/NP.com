/* One-off backfill CLI: run in the Render API container AFTER `prisma migrate deploy`:
   DATABASE_URL="$DATABASE_URL" node apps/api/dist/apps/api/src/scripts/backfill-cms-pages.js --dry-run   # preview
   DATABASE_URL="$DATABASE_URL" node apps/api/dist/apps/api/src/scripts/backfill-cms-pages.js              # apply
   Idempotent; old `sections` column is kept. Needs only Node.js + Prisma Client (no dev dependencies). */
import { PrismaClient } from "@nutropact/database";
import { BlocksArraySchema, type Block } from "@nutropact/blocks";
import { toJson } from "../common/utils/json.util";

function convertible(sections: unknown): sections is Block[] {
  const result = BlocksArraySchema.safeParse(sections);
  return result.success;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const prisma = new PrismaClient();
  try {
    const pages = await prisma.cmsPage.findMany({
      select: { id: true, slug: true, title: true, sections: true, blocks: true },
      orderBy: { updatedAt: "desc" },
    });

    let converted = 0;
    let already = 0;
    const cannot: Array<{ id: string; slug: string; title: string; reason: string }> = [];

    for (const page of pages) {
      const blocksVal = page.blocks as unknown;
      const hasBlocks = Array.isArray(blocksVal) && (blocksVal as unknown[]).length > 0;
      if (hasBlocks) { already++; continue; }

      const sections = page.sections as unknown;
      if (!Array.isArray(sections) || sections.length === 0) {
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
            data: { blocks: toJson(sections), version: 1 },
          });
        }
        converted++;
      } else {
        cannot.push({ id: page.id, slug: page.slug, title: page.title, reason: "sections JSON is not a valid block array" });
      }
    }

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
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((e) => {
  console.error("backfill failed:", e);
  process.exitCode = 1;
});
