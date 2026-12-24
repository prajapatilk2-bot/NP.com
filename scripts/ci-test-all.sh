#!/usr/bin/env bash
# Runs every integration test suite against the BUILT apps — the same way CI does (and the same way production runs them).
#
# Prerequisites (CI installs them; locally you need them running):
#   • Postgres + Redis reachable via DATABASE_URL / REDIS_URL, migrated and seeded
#   • apps/api/dist built (pnpm --filter @nutropact/api build), apps/storefront/.next and apps/admin/.next built
#   • psql, redis-cli, python3, curl, node + `playwright` (global) with chromium
#
# The API is restarted before each suite (so per-suite rate-limit counters start clean). All suites but security-test run with
# the test-only overrides below; security-test runs against an API with the DEFAULT limits/SSRF rules, because that is what it asserts.
set -uo pipefail
cd "$(dirname "$0")/.."
LOG_DIR=${LOG_DIR:-$(mktemp -d)}
mkdir -p "$LOG_DIR"
API_PORT=${PORT:-3001}
export NODE_PATH="$(npm root -g 2>/dev/null):/usr/lib/node_modules${NODE_PATH:+:$NODE_PATH}"

stop_all() { pkill -f "apps/api/dist/apps/api/src/main.js" 2>/dev/null || true; pkill -f "next start" 2>/dev/null || true; pkill -f "next-server" 2>/dev/null || true; }
trap 'stop_all' EXIT

wait_for() { # url, tries
  for _ in $(seq 1 "${2:-60}"); do curl -s -m 5 -o /dev/null "$1" && return 0; sleep 1; done
  echo "timed out waiting for $1"; return 1
}

start_api() { # KEY=VALUE overrides…
  pkill -f "apps/api/dist/apps/api/src/main.js" 2>/dev/null || true; sleep 1
  (env -u NODE_PATH "$@" nohup node apps/api/dist/apps/api/src/main.js > "$LOG_DIR/api.log" 2>&1 &)
  wait_for "http://localhost:$API_PORT/health" 60 || { tail -n 30 "$LOG_DIR/api.log"; exit 1; }
}

start_web() {
  (cd apps/storefront && NODE_ENV=production nohup npx next start -p 3000 > "$LOG_DIR/storefront.log" 2>&1 &)
  (cd apps/admin && NODE_ENV=production nohup npx next start -p 3002 > "$LOG_DIR/admin.log" 2>&1 &)
  wait_for http://localhost:3000/ 60 && wait_for http://localhost:3002/login 60 || { tail -n 20 "$LOG_DIR"/storefront.log "$LOG_DIR"/admin.log; exit 1; }
}

OVERRIDES=(RATE_LIMIT_GLOBAL_PER_MIN=1000000 X_VISITOR_IP_SECRET=x-visitor-ip-test-secret SSRF_DEV_ALLOWLIST=127.0.0.1:4599 GOOGLE_PLACES_BASE_URL=http://127.0.0.1:4599 PROVIDER_MOCK_BASE_URL=http://127.0.0.1:4598 API_PUBLIC_URL=http://localhost:3001 ROAS_META_BASE_URL=http://127.0.0.1:4597 ROAS_GOOGLE_OAUTH_URL=http://127.0.0.1:4597 ROAS_GOOGLE_ADS_URL=http://127.0.0.1:4597 ROAS_TIKTOK_BASE_URL=http://127.0.0.1:4597 ROAS_PINTEREST_BASE_URL=http://127.0.0.1:4597 ROAS_SCHEDULER_DISABLED=true)
SUITES=(integration-test phase2-test phase3-test phase3b-test phase3c-test phase4a-test phase4b-test phase4c-test shipping-test marketing-test testimonials-test uploads-test admin-uploads-ui-test multi-gateway-test partial-cod-test navigation-test settings-signup-test roas-test product-sections-test media-test blocks-mobile-test storefront-responsive-media-test admin-phase-a-ui-test payments-delivery-test payments-delivery-ui-test wallet-test wallet-ui-test unit-test membership-test membership-ui-test cms-pages-test link-picker-test)

stop_all; sleep 1
start_web
failed=()
for s in "${SUITES[@]}"; do
  start_api "${OVERRIDES[@]}"
  echo "══ $s"
  bash "scripts/$s.sh" > "$LOG_DIR/$s.out" 2>&1; rc=$?
  grep -E "^FAIL|Passed:|passed," "$LOG_DIR/$s.out" | cut -c1-300
  if [ "$rc" != 0 ] || grep -qE "^FAIL|Failed: [1-9]|[1-9][0-9]* failed" "$LOG_DIR/$s.out"; then failed+=("$s"); fi
done

start_api   # default limits + SSRF rules
echo "══ security-test"
bash scripts/security-test.sh > "$LOG_DIR/security-test.out" 2>&1; rc=$?
grep -E "^FAIL|Passed:|passed," "$LOG_DIR/security-test.out" | cut -c1-300
if [ "$rc" != 0 ] || grep -qE "^FAIL|Failed: [1-9]" "$LOG_DIR/security-test.out"; then failed+=("security-test"); fi

echo
if [ "${#failed[@]}" -gt 0 ]; then echo "❌ FAILED suites: ${failed[*]}  (logs: $LOG_DIR)"; exit 1; fi
echo "✅ all $(( ${#SUITES[@]} + 1 )) suites passed"
