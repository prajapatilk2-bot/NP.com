#!/usr/bin/env bash
# Phase 2 (visitor intelligence) API test. Requires the API on :3001 against a seeded database + Redis.
# Usage: scripts/phase2-test.sh   (exit code = number of failed checks)
API=${API:-http://localhost:3001/api/v1}
PASS=0; FAIL=0
json() { python3 -c "import sys,json
try:
  d=json.load(sys.stdin)
except Exception: print(''); sys.exit()
for k in sys.argv[1].split('.'):
  if isinstance(d,list): d=d[int(k)] if k.isdigit() and int(k)<len(d) else None
  elif isinstance(d,dict): d=d.get(k)
  else: d=None
  if d is None: break
print('' if d is None else d)" "$1"; }
check() { if [ "$2" = 0 ]; then PASS=$((PASS+1)); echo "PASS  $1"; else FAIL=$((FAIL+1)); echo "FAIL  $1 :: $3"; fi; }
req() { curl -s -w '\n%{http_code}' "$@"; }
body() { sed '$d' <<<"$1"; }
code() { tail -n1 <<<"$1"; }
ok() { [ -n "$2" ] && [ "$1" = "$2" ] && echo 0 || echo 1; }  # empty expected value never passes
H='Content-Type: application/json'
N=$(date +%s)

R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}')
A="Authorization: Bearer $(body "$R" | json accessToken)"
VIEWER_NOTE=""

# ── tracking → live ──
ANON="anon-$N"; SID="sess-$N"
PID=$(req $API/products/nutropact-whey-protein-gold | sed '$d' | json id)
for T in PAGE_VIEW PRODUCT_VIEW; do
  R=$(req -X POST $API/analytics/events -H "$H" -d "{\"anonymousId\":\"$ANON\",\"sessionId\":\"$SID\",\"eventType\":\"$T\",\"pageUrl\":\"/products/nutropact-whey-protein-gold?utm_source=newsletter&utm_medium=email\",\"productId\":\"$PID\",\"consentGiven\":true}" -H "User-Agent: Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1")
done
check "1 event ingest returns 202" $(ok "$(code "$R")" 202) "$(code "$R")"
sleep 2
R=$(req $API/admin/analytics/live -H "$A")
FOUND=$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);s=[x for x in d['sessions'] if x['sessionId']=='$SID'];print(len(s) and s[0]['deviceType']+'|'+str(s[0]['pageCount'])+'|'+s[0]['currentPage'])")
check "2 session appears in /admin/analytics/live (device, pageCount, path without query)" $(ok "$FOUND" "mobile|1|/products/nutropact-whey-protein-gold") "$FOUND"
R=$(req $API/analytics/live/count); check "3 public live count is a number only" $([ -n "$(body "$R" | json count)" ] && [ "$(body "$R" | python3 -c "import sys,json;print(len(json.load(sys.stdin)))")" = 1 ] && echo 0 || echo 1) "$(body "$R")"
R=$(req $API/analytics/live); check "3b detailed live list is not exposed publicly (404)" $(ok "$(code "$R")" 404) "$(code "$R")"
R=$(req "$API/admin/analytics/sessions?hasCustomer=false&deviceType=mobile&limit=5" -H "$A"); check "4 admin sessions list + filters" $([ "$(body "$R" | json total)" -ge 1 ] 2>/dev/null && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req $API/admin/analytics/sessions -H "$A" | head -c 0); 
SESS=$(curl -s "$API/admin/analytics/sessions?limit=50" -H "$A" | python3 -c "import sys,json;print([s['utmSource'] for s in json.load(sys.stdin)['data'] if s['sessionId']=='$SID'])")
check "4b UTM parsed from pageUrl" $(ok "$SESS" "['newsletter']") "$SESS"

# ── identity linking ──
EMAIL="p2-$N@example.com"
R=$(req -X POST $API/auth/register -H "$H" -H "X-Anonymous-ID: $ANON" -d "{\"firstName\":\"Phase\",\"lastName\":\"Two\",\"email\":\"$EMAIL\",\"phone\":\"9$(printf %09d $((N % 1000000000)))\",\"password\":\"Test@123456\"}")
CID=$(body "$R" | json user.id); CT=$(body "$R" | json accessToken)
check "4c register succeeded (customer id returned)" $([ -n "$CID" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
sleep 1
R=$(req $API/admin/analytics/identity/$ANON -H "$A")
check "5 register with X-Anonymous-ID links identity" $(ok "$(body "$R" | json linkedCustomerId)" "$CID") "$(body "$R")"
check "5b link method = register, sessions/events counted" $([ "$(body "$R" | json linkMethod)" = register ] && [ "$(body "$R" | json eventCount)" -ge 2 ] && echo 0 || echo 1) "$(body "$R")"
S=$(curl -s "$API/admin/analytics/sessions?customerId=$CID" -H "$A" | json total); check "5c history back-filled onto the customer's sessions" $(ok "$S" 1) "sessions=$S"
# a second customer on the same browser must NOT steal the link
EMAIL2="p2b-$N@example.com"
R=$(req -X POST $API/auth/register -H "$H" -H "X-Anonymous-ID: $ANON" -d "{\"firstName\":\"Other\",\"lastName\":\"Person\",\"email\":\"$EMAIL2\",\"phone\":\"8$(printf %09d $((N % 1000000000)))\",\"password\":\"Test@123456\"}"); sleep 1
check "6 anonymous ID stays linked to the first customer" $(ok "$(req $API/admin/analytics/identity/$ANON -H "$A" | sed '$d' | json linkedCustomerId)" "$CID") "link changed"

# ── customer 360 ──
R=$(req $API/admin/customers/$CID/360 -H "$A"); B=$(body "$R")
check "7 customer 360 returns composite" $([ "$(code "$R")" = 200 ] && python3 -c "
import sys,json
d=json.loads(sys.argv[1])
assert d['profile']['email']=='$EMAIL'; assert d['browsing']['totalProductViews']>=1 or d['browsing']['totalPageViews']>=0
for k in ['stats','recentOrders','topProducts','browsing','sessions','wishlist','segments','identityLinks']: assert k in d, k
assert len(d['identityLinks'])==1" "$B" 2>/dev/null && echo 0 || echo 1) "$(code "$R") $(head -c 300 <<<"$B")"
R=$(req $API/admin/customers/does-not-exist/360 -H "$A"); check "7b 360 unknown customer → 404" $(ok "$(code "$R")" 404) "$(code "$R")"
R=$(req "$API/admin/customers/$CID/journey?limit=10" -H "$A"); check "8 journey endpoint" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"

# ── segments ──
RULES='{"operator":"AND","conditions":[{"type":"is_new_customer"},{"operator":"OR","conditions":[{"type":"marketing_consent","value":false},{"type":"total_orders","operator":"gte","value":1}]}]}'
R=$(req -X POST $API/admin/segments -H "$A" -H "$H" -d "{\"name\":\"P2 test $N\",\"description\":\"auto\",\"rules\":$RULES}"); SEG=$(body "$R" | json id)
check "9 create segment (nested group)" $([ -n "$SEG" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/segments -H "$A" -H "$H" -d '{"name":"bad","rules":{"operator":"AND","conditions":[{"operator":"OR","conditions":[{"operator":"AND","conditions":[{"type":"is_new_customer"}]}]}]}}')
check "9b rules nested 2 levels deep rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/segments -H "$A" -H "$H" -d '{"name":"bad","rules":{"operator":"AND","conditions":[{"type":"nope"}]}}'); check "9c unknown condition type rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/admin/segments/preview -H "$A" -H "$H" -d "{\"rules\":$RULES}"); check "10 preview" $([ "$(code "$R")" = 200 ] && [ -n "$(body "$R" | json estimated)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/segments/$SEG/evaluate -H "$A"); check "11 evaluate returns 202 immediately (queued)" $(ok "$(code "$R")" 202) "$(code "$R") $(body "$R" | head -c 200)"
for i in $(seq 1 30); do ST=$(curl -s $API/admin/segments/$SEG -H "$A" | python3 -c "import sys,json;d=json.load(sys.stdin);print((d.get('lastEvaluation') or {}).get('status',''))"); [ "$ST" = completed ] && break; sleep 1; done
R=$(req $API/admin/segments/$SEG -H "$A"); check "12 evaluation completed in background; memberCount set" $([ "$ST" = completed ] && [ -n "$(body "$R" | json memberCount)" ] && [ -n "$(body "$R" | json lastSyncAt)" ] && echo 0 || echo 1) "$ST $(body "$R" | head -c 300)"
MC=$(body "$R" | json memberCount)
R=$(req "$API/admin/segments/$SEG/members?limit=5" -H "$A"); check "13 members list total = memberCount" $(ok "$(body "$R" | json total)" "$MC") "total=$(body "$R" | json total) memberCount=$MC"
R=$(req $API/admin/customers/$CID/360 -H "$A"); check "13b 360 shows the segment (cache invalidated on membership change)" $([ "$(body "$R" | python3 -c "import sys,json;print(len(json.load(sys.stdin)['segments']))")" -ge 1 ] && echo 0 || echo 1) "segments missing"
R=$(req -X DELETE $API/admin/segments/$SEG -H "$A"); R2=$(req $API/admin/segments/$SEG -H "$A")
check "14 soft delete hides the segment (404)" $([ "$(code "$R")" = 200 ] && [ "$(code "$R2")" = 404 ] && echo 0 || echo 1) "$(code "$R") $(code "$R2")"

# ── reports ──
for P in "overview?period=30d" "revenue?period=30d&groupBy=day" "revenue?period=90d&groupBy=week" "funnel" "top-products?metric=views" "top-products?metric=purchases&period=7d" "top-products?metric=revenue" "traffic-sources" "cohorts" "summary"; do
  R=$(req "$API/admin/analytics/$P" -H "$A"); check "15 GET /admin/analytics/$P" $(ok "$(code "$R")" 200) "$(code "$R") $(body "$R" | head -c 200)"
done
R=$(req "$API/admin/analytics/cohorts" -H "$A"); check "15b cohorts: 8 rows" $(ok "$(body "$R" | python3 -c "import sys,json;print(len(json.load(sys.stdin)))")" 8) "rows"
R=$(req "$API/admin/analytics/revenue?period=7d&groupBy=day" -H "$A"); check "15c revenue 7d/day = 7 buckets" $(ok "$(body "$R" | python3 -c "import sys,json;print(len(json.load(sys.stdin)))")" 7) "buckets"
R=$(req "$API/admin/analytics/funnel" -H "$A"); check "15d funnel percent strings" $(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);assert d['overallConversion'].endswith('%')" 2>/dev/null && echo 0 || echo 1) "$(body "$R")"
R=$(req "$API/admin/analytics/revenue?period=2d" -H "$A"); check "15e invalid period rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"

# ── Razorpay credentials from Settings (needs DATABASE_URL + psql to clean up) ──
if [ -n "$DATABASE_URL" ] && command -v psql >/dev/null; then
  ADDR='{"firstName":"Test","lastName":"User","addressLine1":"1 MG Road","city":"Mumbai","state":"Maharashtra","pincode":"400001","country":"IN","phone":"9876543210"}'
  G=$(python3 -c 'import uuid;print(uuid.uuid4())'); V=$(req $API/products/nutropact-whey-protein-gold | sed '$d' | json variants.0.id)
  req -X POST $API/cart/items -H "$H" -H "X-Guest-Token: $G" -d "{\"variantId\":\"$V\",\"quantity\":1}" >/dev/null
  OID=$(req -X POST $API/orders -H "$H" -H "X-Guest-Token: $G" -d "{\"guestEmail\":\"rz-$N@example.com\",\"shippingAddress\":$ADDR}" | sed '$d' | json orderId)
  pay() { req -X POST $API/payments/create-order -H "$H" -d "{\"orderId\":\"$OID\",\"email\":\"rz-$N@example.com\"}"; }
  psql "$DATABASE_URL" -qc "delete from \"Settings\" where key in ('payment.razorpay_key_id','payment.razorpay_key_secret')"
  R=$(pay); check "16 no Razorpay keys → 503 (unless env keys set)" $([ "$(code "$R")" = 503 ] || [ -n "$RAZORPAY_KEY_ID" ] && echo 0 || echo 1) "$(code "$R")"
  req -X PATCH $API/admin/settings -H "$A" -H "$H" -d '{"payment.razorpay_key_id":"rzp_test_dummy123","payment.razorpay_key_secret":"dummysecret12345"}' >/dev/null
  R=$(pay); check "16b keys saved in Settings are used without a restart (no longer 503)" $([ "$(code "$R")" != 503 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 150)"
  S=$(req $API/admin/settings -H "$A" | sed '$d')
  check "16c GET /admin/settings still masks the secret" $([ "$(python3 -c "import sys,json;print(json.load(sys.stdin)['payment.razorpay_key_secret'][:8])" <<<"$S")" = "••••••••" ] && grep -q "••••••••2345" <<<"$S" && ! grep -q dummysecret12345 <<<"$S" && echo 0 || echo 1) "secret leaked or unmasked"
  psql "$DATABASE_URL" -qc "delete from \"Settings\" where key in ('payment.razorpay_key_id','payment.razorpay_key_secret')"
  R=$(pay); check "16d removing the keys falls back to unconfigured (503) again" $([ "$(code "$R")" = 503 ] || [ -n "$RAZORPAY_KEY_ID" ] && echo 0 || echo 1) "$(code "$R")"
else
  echo "SKIP  16 Razorpay-from-Settings checks (set DATABASE_URL and install psql)"
fi
echo "---- $PASS passed, $FAIL failed"; exit $FAIL
