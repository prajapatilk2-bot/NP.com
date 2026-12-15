/* One-off CLI: node apps/api/dist/apps/api/src/scripts/backfill-block-media.js [--dry-run] */
import { PrismaClient } from "@nutropact/database";
import { migrateLegacyBlockMedia } from "../modules/product-sections/block-media";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const prisma = new PrismaClient();
  try {
    console.log(`[backfill-block-media] start (dry_run=${dryRun})`);
    const report = await migrateLegacyBlockMedia(prisma, { dryRun, log: (m) => console.log(m) });
    console.log(`[backfill-block-media] done ${JSON.stringify(report)}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
