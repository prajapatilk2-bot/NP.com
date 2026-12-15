#!/usr/bin/env bash
# One-off: convert block media references saved as Cloudinary public ids into Media record ids.
# Idempotent; reads that run before this still work (the API resolves legacy ids at read time and falls back to externalUrl).
#
#   DATABASE_URL=postgres://... bash scripts/backfill-block-media.sh [--dry-run]
#
# Needs the API built (pnpm --filter @nutropact/api build).
set -euo pipefail
cd "$(dirname "$0")/.."
exec node apps/api/dist/apps/api/src/scripts/backfill-block-media.js "$@"
