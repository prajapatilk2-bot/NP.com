import { MediaKind, MediaSource, type Media, type PrismaClient } from "@nutropact/database";
import { collectMediaRefs, mapMediaRefs } from "@nutropact/blocks";

/** The subset of a Media record the storefront needs to render through ResponsiveMedia. */
export interface PublicMedia {
  id: string;
  url: string;
  kind: "IMAGE" | "VIDEO";
  width: number | null;
  height: number | null;
  blurDataUrl: string | null;
  posterUrl: string | null;
  variants: unknown;
  alt: string | null;
  focalX: number | null;
  focalY: number | null;
  mimeType: string | null;
  playback: unknown;
}

export const toPublicMedia = (m: Media): PublicMedia => ({
  id: m.id, url: m.url, kind: m.kind, width: m.width, height: m.height, blurDataUrl: m.blurDataUrl,
  posterUrl: m.posterUrl, variants: m.variants, alt: m.alt, focalX: m.focalX, focalY: m.focalY, mimeType: m.mimeType, playback: m.playback,
});

/**
 * Look up the Media record for each id a block references. A reference normally holds a Media.id; blocks saved before the
 * media table was wired in hold the Cloudinary public id instead, which Media.storageKey also stores — so match on both.
 * The returned map is keyed by the id as written in the block.
 */
export async function resolveMediaRefs(prisma: PrismaClient, ids: Iterable<string>): Promise<Map<string, Media>> {
  const wanted = [...new Set(ids)];
  const found = new Map<string, Media>();
  if (!wanted.length) return found;
  const rows = await prisma.media.findMany({ where: { OR: [{ id: { in: wanted } }, { storageKey: { in: wanted } }] } });
  for (const id of wanted) {
    const hit = rows.find((r) => r.id === id) ?? rows.find((r) => r.storageKey === id);
    if (hit) found.set(id, hit);
  }
  return found;
}

/** Save-time: rewrite legacy Cloudinary ids to Media ids; drop references that match nothing (the externalUrl is kept). */
export async function normalizeBlockMedia<T>(prisma: PrismaClient, blocks: T): Promise<T> {
  const refs = collectMediaRefs(blocks);
  if (!refs.size) return blocks;
  const found = await resolveMediaRefs(prisma, refs);
  return mapMediaRefs(blocks, (id) => found.get(id)?.id);
}

/** Read-time: `{ [idAsWrittenInBlock]: PublicMedia }` for every reference that resolves. Unresolved ones fall back to externalUrl in the renderer. */
export async function mediaMapForBlocks(prisma: PrismaClient, blocks: unknown): Promise<Record<string, PublicMedia>> {
  const found = await resolveMediaRefs(prisma, collectMediaRefs(blocks));
  return Object.fromEntries([...found].map(([ref, m]) => [ref, toPublicMedia(m)]));
}

const VIDEO_EXT = /\.(mp4|webm)(\?|#|$)/i;

export interface BlockMediaMigrationReport {
  rowsScanned: number; rowsChanged: number; refsRelinked: number; refsCreated: number; refsDropped: number; dryRun: boolean;
}

/**
 * One-off, idempotent: convert every legacy Cloudinary-id reference in ProductSection and SectionTemplate blocks into a Media
 * record id. Order of preference per reference: existing Media.id (untouched) → Media whose storageKey is that Cloudinary id →
 * new Media record built from the block's externalUrl → drop the dangling id. Safe to re-run.
 */
export async function migrateLegacyBlockMedia(prisma: PrismaClient, opts: { dryRun?: boolean; log?: (m: string) => void } = {}): Promise<BlockMediaMigrationReport> {
  const dryRun = !!opts.dryRun;
  const log = opts.log ?? (() => undefined);
  const report: BlockMediaMigrationReport = { rowsScanned: 0, rowsChanged: 0, refsRelinked: 0, refsCreated: 0, refsDropped: 0, dryRun };

  const migrateRows = async (table: "productSection" | "sectionTemplate") => {
    const rows: Array<{ id: string; blocks: unknown }> = table === "productSection"
      ? await prisma.productSection.findMany({ select: { id: true, blocks: true } })
      : await prisma.sectionTemplate.findMany({ select: { id: true, blocks: true } });

    for (const row of rows) {
      report.rowsScanned++;
      const refs = collectMediaRefs(row.blocks);
      if (!refs.size) continue;
      const found = await resolveMediaRefs(prisma, refs);

      // Pre-compute replacements (async work cannot happen inside the synchronous mapper).
      const urlFor = new Map<string, string | undefined>();
      mapMediaRefs(row.blocks, (id, url) => { if (!found.has(id) && url) urlFor.set(id, url); return id; });
      const created = new Map<string, string>();
      for (const [legacyId, url] of urlFor) {
        const cloudinary = /^https:\/\/res\.cloudinary\.com\//.test(url!);
        log(`  ${table} ${row.id}: ${legacyId} has no Media row → ${dryRun ? "would create" : "creating"} from ${url}`);
        if (dryRun) { created.set(legacyId, "DRY_RUN"); report.refsCreated++; continue; }
        const m = await prisma.media.create({
          data: {
            kind: VIDEO_EXT.test(url!) ? MediaKind.VIDEO : MediaKind.IMAGE,
            source: cloudinary ? MediaSource.UPLOAD : MediaSource.EXTERNAL,
            ...(cloudinary ? { storageKey: legacyId } : {}),
            url: url!,
          },
        });
        created.set(legacyId, m.id);
        report.refsCreated++;
      }

      let changed = false;
      const next = mapMediaRefs(row.blocks, (id) => {
        const hit = found.get(id);
        if (hit) { if (hit.id !== id) { changed = true; report.refsRelinked++; } return hit.id; }
        const made = created.get(id);
        if (made) { changed = true; return made; }
        changed = true; report.refsDropped++;
        log(`  ${table} ${row.id}: ${id} has no Media row and no externalUrl → dropping reference`);
        return undefined;
      });
      if (!changed && urlFor.size === 0) continue;
      report.rowsChanged++;
      if (dryRun) continue;
      const data = { blocks: next as never };
      if (table === "productSection") await prisma.productSection.update({ where: { id: row.id }, data });
      else await prisma.sectionTemplate.update({ where: { id: row.id }, data });
    }
  };

  await migrateRows("productSection");
  await migrateRows("sectionTemplate");
  return report;
}
