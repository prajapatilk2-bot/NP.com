#!/usr/bin/env bash
# Unit tests (no services needed): the API pricing engine + zone matching/CSV, and the blocks package.
# Prints "Passed: N  Failed: M" so ci-test-all.sh can read it like every other suite.
cd "$(dirname "$0")/.."
OUT=$(mktemp)
pnpm --filter @nutropact/api exec vitest run src > "$OUT" 2>&1; A=$?
pnpm --filter @nutropact/blocks exec vitest run >> "$OUT" 2>&1; B=$?
cat "$OUT" | grep -E "✓|✗|×|FAIL|Tests " | sed -E 's/\x1b\[[0-9;]*m//g'
P=$(grep -Eo "Tests +[0-9]+ passed" "$OUT" | grep -Eo "[0-9]+" | paste -sd+ | bc)
F=$(grep -Eo "[0-9]+ failed" "$OUT" | grep -Eo "[0-9]+" | paste -sd+ | bc)
rm -f "$OUT"
echo "Passed: ${P:-0}  Failed: ${F:-0}"
[ "$A" = 0 ] && [ "$B" = 0 ] && [ "${P:-0}" -gt 0 ]
