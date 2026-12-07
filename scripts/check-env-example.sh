#!/usr/bin/env bash
# Fails if the code reads an environment variable that .env.example does not document, or if a variable the API validates at
# startup (apps/api/src/common/startup-validator.ts) is missing from the template. Run from the repo root.
set -euo pipefail
cd "$(dirname "$0")/.."
documented=$(grep -oE '^[A-Z][A-Z0-9_]+=' .env.example | tr -d '=' | sort -u)
used=$(grep -rhoE 'process\.env\.[A-Z][A-Z0-9_]+' apps/*/src apps/*/next.config.mjs packages/database/src --include='*.ts' --include='*.tsx' --include='*.mjs' --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=dist | sed 's/process\.env\.//' | sort -u)
required=$(grep -oE '"[A-Z][A-Z0-9_]+"' <(grep -m1 'const required' apps/api/src/common/startup-validator.ts) | tr -d '"' | sort -u)
# Provided by the platform / toolchain, not configuration.
ignore='^(NODE_ENV)$'
missing=$(comm -23 <(echo "$used" | grep -vE "$ignore") <(echo "$documented") || true)
missing_required=$(comm -23 <(echo "$required") <(echo "$documented") || true)
status=0
if [ -n "$missing" ]; then echo "Variables read by the code but missing from .env.example:"; echo "$missing" | sed 's/^/  - /'; status=1; fi
if [ -n "$missing_required" ]; then echo "Startup-validated variables missing from .env.example:"; echo "$missing_required" | sed 's/^/  - /'; status=1; fi
if grep -nE '(rzp_live|sk_live|AKIA[0-9A-Z]{16}|[0-9a-f]{64})' .env.example; then echo "Possible real secret in .env.example"; status=1; fi
[ "$status" = 0 ] && echo "✅ .env.example documents all $(echo "$used" | wc -l) variables the code reads (+ $(echo "$required" | wc -l) startup-validated)."
exit $status
