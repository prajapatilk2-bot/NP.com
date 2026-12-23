#!/usr/bin/env bash
# One-off backfill: copy each CmsPage's `sections` JSON into the new `blocks` column
// where it is valid against the block schema (packages/blocks). Idempotent.
//
//   DATABASE_URL=postgresql://nutropact:change-me@localhost:5432/nutropact \
//     npx tsx scripts/backfill-cms-pages.ts [--dry-run]
//
// Render shell (run in the API container AFTER `prisma migrate deploy` has run):
//
//   DATABASE_URL="$DATABASE_URL" node apps/api/dist/apps/api/src/scripts/backfill-cms-pages.js --dry-run   # preview
//   DATABASE_URL="$DATABASE_URL" node apps/api/dist/apps/api/src/scripts/backfill-cms-pages.js              # apply
//
// With --dry-run nothing is written; the script reports pages that cannot be converted.
//
// The old `sections` column is intentionally NOT removed in this PR.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node apps/api/dist/apps/api/src/scripts/backfill-cms-pages.js "$@"
