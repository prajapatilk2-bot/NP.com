-- Media: per-asset video playback defaults ({ autoplay, loop, muted }); NULL = storefront defaults.
ALTER TABLE "Media" ADD COLUMN "playback" JSONB;

-- Banner: optional tablet image (URL + Media link). Fallback order on the storefront: mobile -> tablet -> desktop.
ALTER TABLE "Banner" ADD COLUMN "tabletImageUrl" TEXT;
ALTER TABLE "Banner" ADD COLUMN "tabletImageMediaId" TEXT;
ALTER TABLE "Banner" ADD CONSTRAINT "Banner_tabletImageMediaId_fkey" FOREIGN KEY ("tabletImageMediaId") REFERENCES "Media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Rollback (manual):
--   ALTER TABLE "Banner" DROP CONSTRAINT "Banner_tabletImageMediaId_fkey";
--   ALTER TABLE "Banner" DROP COLUMN "tabletImageMediaId", DROP COLUMN "tabletImageUrl";
--   ALTER TABLE "Media" DROP COLUMN "playback";
