#!/bin/sh
# Safe migration wrapper — runs before the API starts on every deploy (Dockerfile CMD).
#   - `prisma migrate deploy` is idempotent: it applies only unapplied migrations and never resets or drops anything.
#   - If it fails, `set -e` aborts the container start, so the new version never serves traffic against a half-migrated schema
#     (Render keeps the previous deploy running).
#   - Neon: migrations must use the DIRECT (non-pooled) connection — pgBouncer breaks Prisma's advisory locks.
set -e

echo "[deploy] Running database migrations..."

if [ -n "$DIRECT_URL" ]; then
  export DATABASE_URL="$DIRECT_URL"
  echo "[deploy] Using DIRECT_URL for migrations."
fi

cd "$(dirname "$0")/../packages/database"
npx prisma migrate deploy
echo "[deploy] Migrations complete."
