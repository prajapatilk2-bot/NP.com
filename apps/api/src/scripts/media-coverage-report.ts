/*
 * Read-only: how many URL-only images still lack a Media record.
 *   node apps/api/dist/apps/api/src/scripts/media-coverage-report.js [--json] [--fail-on-missing]
 * Nothing is written. Fix what it reports with scripts/backfill-media-links.sh and scripts/backfill-block-media.sh.
 */
import { PrismaClient } from "@nutropact/database";
import { collectMediaRefs, isMediaIdKey } from "@nutropact/blocks";
import { resolveMediaRefs } from "../modules/product-sections/block-media";

interface Row { source: string; withUrl: number; withMedia: number; missing: number }

/** URL-only block images: an externalUrl with no mediaId next to it. */
function countUrlOnlyBlockImages(value: unknown): number {
  let n = 0;
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    for (const [k, val] of Object.entries(o)) {
      if (/ExternalUrl$/.test(k) || k === "externalUrl") {
        const idKey = k === "externalUrl" ? "mediaId" : `${k.slice(0, -"ExternalUrl".length)}MediaId`;
        if (isMediaIdKey(idKey) && typeof val === "string" && val && !o[idKey]) n++;
      } else walk(val);
    }
  };
  walk(value);
  return n;
}

async function main() {
  const json = process.argv.includes("--json");
  const failOnMissing = process.argv.includes("--fail-on-missing");
  const prisma = new PrismaClient();
  try {
    const rows: Row[] = [];
    const add = (source: string, withUrl: number, withMedia: number) => rows.push({ source, withUrl, withMedia, missing: withUrl - withMedia });

    const [bannerTotal, bDesk, bMob, bMobM, bTab, bTabM] = await Promise.all([
      prisma.banner.count(),
      prisma.banner.count({ where: { imageMediaId: { not: null } } }),
      prisma.banner.count({ where: { mobileImageUrl: { not: null } } }),
      prisma.banner.count({ where: { mobileImageUrl: { not: null }, mobileImageMediaId: { not: null } } }),
      prisma.banner.count({ where: { tabletImageUrl: { not: null } } }),
      prisma.banner.count({ where: { tabletImageUrl: { not: null }, tabletImageMediaId: { not: null } } }),
    ]);
    add("Banner.imageUrl (desktop)", bannerTotal, bDesk);
    add("Banner.mobileImageUrl", bMob, bMobM);
    add("Banner.tabletImageUrl", bTab, bTabM);

    const [cUrl, cMedia, pUrl, pMedia] = await Promise.all([
      prisma.productCategory.count({ where: { imageUrl: { not: null } } }),
      prisma.productCategory.count({ where: { imageUrl: { not: null }, imageMediaId: { not: null } } }),
      prisma.productImage.count(),
      prisma.productImage.count({ where: { mediaId: { not: null } } }),
    ]);
    add("ProductCategory.imageUrl", cUrl, cMedia);
    add("ProductImage.url", pUrl, pMedia);

    // Blocks (live sections, drafts and templates)
    const blockRows = [
      ...(await prisma.productSection.findMany({ select: { blocks: true } })),
      ...(await prisma.sectionTemplate.findMany({ select: { blocks: true } })),
    ];
    const refs = new Set<string>();
    let urlOnly = 0;
    for (const r of blockRows) { collectMediaRefs(r.blocks, refs); urlOnly += countUrlOnlyBlockImages(r.blocks); }
    const resolved = await resolveMediaRefs(prisma, refs);
    const legacy = [...refs].filter((id) => !resolved.has(id)).length;
    const legacyCloudinary = [...refs].filter((id) => resolved.has(id) && !(resolved.get(id)!.id === id)).length;
    add("Block media refs (resolve to a Media record)", refs.size, resolved.size);

    const totalMissing = rows.reduce((s, r) => s + r.missing, 0) + urlOnly;
    const report = {
      rows,
      blocks: { urlOnlyImages: urlOnly, referencesWithNoMediaRecord: legacy, legacyCloudinaryIdsResolvedViaStorageKey: legacyCloudinary },
      totalLackingMediaRecord: totalMissing,
      fix: totalMissing > 0 ? ["bash scripts/backfill-media-links.sh --dry-run", "bash scripts/backfill-block-media.sh --dry-run"] : [],
    };

    if (json) console.log(JSON.stringify(report));
    else {
      console.log("\nMedia coverage (read-only)\n");
      const w = Math.max(...rows.map((r) => r.source.length));
      console.log(`${"Source".padEnd(w)}  ${"with URL".padStart(8)}  ${"has Media".padStart(9)}  ${"lacking".padStart(7)}`);
      for (const r of rows) console.log(`${r.source.padEnd(w)}  ${String(r.withUrl).padStart(8)}  ${String(r.withMedia).padStart(9)}  ${String(r.missing).padStart(7)}`);
      console.log(`\nBlock images stored as a bare URL (no mediaId): ${urlOnly}`);
      console.log(`Block references whose id matches no Media record: ${legacy}`);
      console.log(`\nTOTAL lacking a Media record: ${totalMissing}`);
      if (totalMissing > 0) console.log("\nFix with:\n  bash scripts/backfill-media-links.sh --dry-run   (banners, categories, product images)\n  bash scripts/backfill-block-media.sh --dry-run   (section blocks)");
    }
    if (failOnMissing && totalMissing > 0) process.exitCode = 2;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
