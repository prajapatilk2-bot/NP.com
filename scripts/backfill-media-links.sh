#!/usr/bin/env bash
# One-off: convert existing Banner/ProductCategory/ProductImage URL fields into Media records
# and wire the new FK.  Run once after the 20261214120000_media_fks migration.
#
#   DATABASE_URL=postgres://... bash scripts/backfill-media-links.sh [--dry-run]
#
# With --dry-run the script prints what it would do but makes no changes.
set -euo pipefail

DRY_RUN=0
for arg in "$@"; do [ "$arg" = "--dry-run" ] && DRY_RUN=1; done

echo "[backfill] Starting media backfill (dry_run=$DRY_RUN)…"

node - "$DRY_RUN" <<'JS'
const { PrismaClient } = require('@prisma/client');
const crypto = require('crypto');
const prisma = new PrismaClient();
const DRY = process.argv[2] === '1';
const cuid = () => 'c' + crypto.randomBytes(11).toString('base64url').slice(0,24);

async function ensureMedia(url) {
  if (!url) return null;
  const existing = await prisma.media.findFirst({ where: { url } });
  if (existing) return existing.id;
  if (DRY) { console.log(`  [dry] would create Media for ${url}`); return 'DRY_ID'; }
  const rec = await prisma.media.create({
    data: { id: cuid(), kind: 'IMAGE', source: 'EXTERNAL', url }
  });
  return rec.id;
}

async function main() {
  let banners = 0, categories = 0, productImages = 0;

  // Banners — desktop image
  const bannersDesk = await prisma.banner.findMany({ where: { imageUrl: { not: null }, imageMediaId: null } });
  for (const b of bannersDesk) {
    const mid = await ensureMedia(b.imageUrl);
    if (!mid) continue;
    if (!DRY) await prisma.banner.update({ where: { id: b.id }, data: { imageMediaId: mid } });
    else console.log(`  [dry] Banner ${b.id}: imageUrl → mediaId ${mid}`);
    banners++;
  }

  // Banners — mobile image
  const bannersM = await prisma.banner.findMany({ where: { mobileImageUrl: { not: null }, mobileImageMediaId: null } });
  for (const b of bannersM) {
    const mid = await ensureMedia(b.mobileImageUrl);
    if (!mid) continue;
    if (!DRY) await prisma.banner.update({ where: { id: b.id }, data: { mobileImageMediaId: mid } });
    else console.log(`  [dry] Banner ${b.id}: mobileImageUrl → mediaId ${mid}`);
    banners++;
  }

  // ProductCategories
  const cats = await prisma.productCategory.findMany({ where: { imageUrl: { not: null }, imageMediaId: null } });
  for (const c of cats) {
    const mid = await ensureMedia(c.imageUrl);
    if (!mid) continue;
    if (!DRY) await prisma.productCategory.update({ where: { id: c.id }, data: { imageMediaId: mid } });
    else console.log(`  [dry] ProductCategory ${c.id}: imageUrl → mediaId ${mid}`);
    categories++;
  }

  // ProductImages
  const imgs = await prisma.productImage.findMany({ where: { url: { not: null }, mediaId: null } });
  for (const i of imgs) {
    const mid = await ensureMedia(i.url);
    if (!mid) continue;
    if (!DRY) await prisma.productImage.update({ where: { id: i.id }, data: { mediaId: mid } });
    else console.log(`  [dry] ProductImage ${i.id}: url → mediaId ${mid}`);
    productImages++;
  }

  console.log(`[backfill] Done. banners=${banners} categories=${categories} productImages=${productImages} (dry=${DRY})`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
JS
