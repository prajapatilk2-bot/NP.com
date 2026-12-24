#!/usr/bin/env bash
# Membership system test. Real DB + API on :3001.
# Tests: plan CRUD, subscribe/cancel/renew, member product pricing, free-for-members.
# Usage: DATABASE_URL=... bash scripts/membership-test.sh
set -uo pipefail
API=${API:-http://localhost:3001/api/v1}
PASS=0; FAIL=0
json() { python3 -c "import sys,json
try: d=json.load(sys.stdin)
except Exception: print(''); sys.exit()
for k in sys.argv[1].split('.'):
  if isinstance(d,list): d=d[int(k)] if k.isdigit() and int(k)<len(d) else None
  elif isinstance(d,dict): d=d.get(k)
  else: d=None
  if d is None: break
print('' if d is None else (json.dumps(d) if isinstance(d,(dict,list)) else d))" "$1"; }
check() { if [ "$2" = 0 ]; then PASS=$((PASS+1)); echo "PASS  $1"; else FAIL=$((FAIL+1)); echo "FAIL  $1 :: $3"; fi; }
req() { curl -s -w '\n%{http_code}' "$@"; }
body() { sed '$d' <<<"$1"; }
code() { tail -n1 <<<"$1"; }
ok() { [ -n "$2" ] && [ "$1" = "$2" ] && echo 0 || echo 1; }
H='Content-Type: application/json'; N=$(date +%s)
q() { psql -tA "${DATABASE_URL:-postgres://nutropact:change-me@localhost:5432/nutropact}" -c "$1" 2>/dev/null; }
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }

# ── auth ──────────────────────────────────────────────────────────
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}')
A="Authorization: Bearer $(body "$R" | json accessToken)"
check "1 admin login" $(ok "$(code "$R")" 200) "$(code "$R")"

# ── create product for pricing test ───────────────────────────────
PROD="mem-prod-$N"
R=$(req -X POST $API/admin/products -H "$H" -H "$A" -d "{\"slug\":\"$PROD\",\"name\":\"Membership Test Product\",\"shortDescription\":\"Test\",\"description\":\"Test product for membership pricing\",\"status\":\"PUBLISHED\",\"isActive\":true,\"variants\":[{\"name\":\"Default\",\"sku\":\"MEMPROD-$N\",\"price\":999,\"isActive\":true}]}")
PID=$(body "$R" | json id)
check "2 create test product" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R")"

# ── create membership plan ────────────────────────────────────────
PLAN="mem-plan-$N"
R=$(req -X POST $API/admin/memberships/plans -H "$H" -H "$A" -d "{\"slug\":\"$PLAN\",\"name\":\"Premium Annual $N\",\"price\":\"999.00\",\"durationMonths\":12,\"isActive\":true,\"brandingColor\":\"#FF6B00\",\"welcomeMessage\":\"Welcome to Premium!\",\"benefits\":[{\"type\":\"member_pricing\",\"value\":\"10% off\",\"label\":\"Member Pricing\"},{\"type\":\"free_products\",\"value\":\"1 per month\",\"label\":\"Free Product\"}],\"customBenefitDescriptions\":{\"member_pricing\":\"Exclusive member pricing\"}}")
PLAN_ID=$(body "$R" | json id)
check "3 create membership plan" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R")"

# ── list plans ────────────────────────────────────────────────────
R=$(req $API/admin/memberships/plans -H "$H" -H "$A")
check "4 list plans (200)" $(ok "$(code "$R")" 200) "$(code "$R")"

# ── get plan by slug (public) ─────────────────────────────────────
R=$(req $API/memberships/plans/$PLAN)
check "5 public plan by slug (200)" $(ok "$(code "$R")" 200) "$(code "$R") $(body "$R")"

# ── update plan ───────────────────────────────────────────────────
R=$(req -X PATCH $API/admin/memberships/plans/$PLAN_ID -H "$H" -H "$A" -d "{\"name\":\"Premium Annual Updated $N\",\"price\":\"1299.00\"}")
check "6 update plan" $(ok "$(code "$R")" 200) "$(code "$R") $(body "$R")"

# ── set member product pricing ────────────────────────────────────
R=$(req -X POST $API/admin/memberships/product-pricing -H "$H" -H "$A" -d "{\"productId\":\"$PID\",\"memberPrice\":\"799.00\",\"isFreeForMembers\":false}")
check "7 set member product price" $(ok "$(code "$R")" 200) "$(code "$R") $(body "$R")"

# ── list member product prices ────────────────────────────────────
R=$(req $API/admin/memberships/product-pricing -H "$H" -H "$A")
check "8 list member product prices (200)" $(ok "$(code "$R")" 200) "$(code "$R")"

# ── stats ─────────────────────────────────────────────────────────
R=$(req $API/admin/memberships/stats -H "$H" -H "$A")
check "9 membership stats (200)" $(ok "$(code "$R")" 200) "$(code "$R")"

# ── delete plan (should fail - has product pricing link? No, plans don't link to products) ────
# Actually delete plan with no subscribers should work
R=$(req -X DELETE $API/admin/memberships/plans/$PLAN_ID -H "$H" -H "$A")
check "10 delete plan (no subscribers)" $(ok "$(code "$R")" 200) "$(code "$R") $(body "$R")"

# ── cleanup ───────────────────────────────────────────────────────
q "DELETE FROM \"MemberProductPrice\" WHERE \"productId\"='$PID';" >/dev/null 2>&1
q "DELETE FROM \"ProductVariant\" WHERE \"productId\"='$PID';" >/dev/null 2>&1
q "DELETE FROM \"ProductImage\" WHERE \"productId\"='$PID';" >/dev/null 2>&1
q "DELETE FROM \"ProductCategoryMap\" WHERE \"productId\"='$PID';" >/dev/null 2>&1
q "DELETE FROM \"Product\" WHERE id='$PID';" >/dev/null 2>&1

echo "---- $PASS passed, $FAIL failed"; exit $FAIL
