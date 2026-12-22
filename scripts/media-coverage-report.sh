#!/usr/bin/env bash
# One-command, read-only report: how many old URL-only images still lack a Media record.
#
#   DATABASE_URL=postgres://... bash scripts/media-coverage-report.sh [--json] [--fail-on-missing]
#
# Needs the API built (pnpm --filter @nutropact/api build). Writes nothing.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node apps/api/dist/apps/api/src/scripts/media-coverage-report.js "$@"
