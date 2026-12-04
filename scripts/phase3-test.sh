#!/usr/bin/env bash
# Phase 3 / Step 8 (advertising) API test. Needs the API on :3001, seeded DB, Redis. DATABASE_URL + psql enable the hashing check.
# Usage: scripts/phase3-test.sh   (exit code = number of failed checks)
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
ok() { [ -n "$2" ] && [ "$1" = "$2" ] && echo 0 || echo 1; }
H='Content-Type: application/json'; N=$(date +%s)
ADDR='{"firstName":"Test","lastName":"User","addressLine1":"123 MG Road","city":"Mumbai","state":"Maharashtra","pincode":"400001","country":"IN","phone":"9876543210"}'

R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); A="Authorization: Bearer $(body "$R" | json accessToken)"
PID=$(req $API/products/nutropact-whey-protein-gold | sed '$d' | json id); VID=$(req $API/products/nutropact-whey-protein-gold | sed '$d' | json variants.0.id)

# ── creatives ──
R=$(req -X POST $API/admin/advertising/creatives -H "$A" -H "$H" -d "{\"name\":\"P3 creative A $N\",\"type\":\"IMAGE\",\"status\":\"ACTIVE\",\"headline\":\"Fuel up\",\"cta\":\"Shop Now\",\"productId\":\"$PID\",\"platforms\":[\"META\",\"INTERNAL\"],\"priority\":80,\"landingPageUrl\":\"/products/nutropact-whey-protein-gold\"}")
CA=$(body "$R" | json id); check "1 create creative" $([ "$(code "$R")" = 201 ] && [ -n "$CA" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/advertising/creatives -H "$A" -H "$H" -d "{\"name\":\"P3 creative B $N\",\"type\":\"VIDEO\",\"status\":\"ACTIVE\",\"platforms\":[\"GOOGLE\"],\"priority\":20}"); CB=$(body "$R" | json id)
R=$(req -X POST $API/admin/advertising/creatives -H "$A" -H "$H" -d '{"name":"x","type":"IMAGE","impressions":99999}'); check "1b performance counters cannot be set (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/admin/advertising/creatives -H "$A" -H "$H" -d '{"name":"x","type":"IMAGE","imageUrl":"javascript:alert(1)"}'); check "1c unsafe URL rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req "$API/admin/advertising/creatives?platform=META&status=ACTIVE&productId=$PID" -H "$A"); check "2 list creatives with filters + performance" $([ "$(body "$R" | json total)" -ge 1 ] 2>/dev/null && [ "$(body "$R" | json data.0.performance.hasData)" = False ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req $API/admin/advertising/creatives/$CA/performance -H "$A"); B=$(body "$R")
check "3 creative performance: zeros + hasData:false (nothing invented)" $(python3 -c "
import sys,json;d=json.loads(sys.argv[1]);assert d['hasData'] is False and d['impressions']==0 and d['ctr']==0 and d['roas']==0 and d['conversionRate']==0" "$B" 2>/dev/null && echo 0 || echo 1) "$B"

# ── segment + campaign ──
R=$(req -X POST $API/admin/segments -H "$A" -H "$H" -d "{\"name\":\"P3 seg $N\",\"rules\":{\"operator\":\"AND\",\"conditions\":[{\"type\":\"marketing_consent\",\"value\":true}]}}"); SEG=$(body "$R" | json id)
R=$(req -X POST $API/admin/advertising/campaigns -H "$A" -H "$H" -d "{\"name\":\"P3 campaign $N\",\"objective\":\"CONVERSIONS\",\"platforms\":[\"META\",\"INTERNAL\"],\"segmentId\":\"$SEG\",\"dailyBudget\":500,\"totalBudget\":5000,\"maxImpressionsPerUser\":2,\"frequencyWindowDays\":7,\"creativeIds\":[\"$CA\",\"$CB\"]}")
CP=$(body "$R" | json id); check "4 create campaign with creatives" $([ "$(code "$R")" = 201 ] && [ -n "$CP" ] && [ "$(body "$R" | json creatives.0.id)" = "$CA" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req -X POST $API/admin/advertising/campaigns -H "$A" -H "$H" -d '{"name":"bad","objective":"CONVERSIONS","dailyBudget":900,"totalBudget":100}'); check "4b dailyBudget > totalBudget rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/admin/advertising/campaigns -H "$A" -H "$H" -d '{"name":"bad","objective":"CONVERSIONS","status":"ACTIVE"}'); check "4c cannot create directly as ACTIVE (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req $API/admin/advertising/campaigns/$CP/performance -H "$A"); B=$(body "$R")
check "5 campaign performance: zeros + hasData:false" $(python3 -c "
import sys,json;d=json.loads(sys.argv[1]);assert d['hasData'] is False and d['impressions']==0 and d['attributedOrders']==0 and d['roas']==0" "$B" 2>/dev/null && echo 0 || echo 1) "$B"
R=$(req $API/admin/advertising/campaigns/$CP/audience-preview -H "$A"); check "6 audience preview returns an estimate" $([ "$(body "$R" | json hasAudience)" = True ] && [ -n "$(body "$R" | json estimated)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req "$API/admin/advertising/campaigns?status=DRAFT&objective=CONVERSIONS&platform=META&segmentId=$SEG" -H "$A"); check "7 list campaigns with filters" $([ "$(body "$R" | json total)" -ge 1 ] 2>/dev/null && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"

# ── audience sync (hashed only) ──
R=$(req -X POST $API/admin/segments/$SEG/evaluate -H "$A"); for i in $(seq 1 30); do ST=$(curl -s $API/admin/segments/$SEG -H "$A" | json lastEvaluation.status); [ "$ST" = completed ] && break; sleep 1; done
R=$(req -X POST $API/admin/advertising/segments/$SEG/sync/META -H "$A"); LOG=$(body "$R" | json syncLogId)
check "8 sync segment to META returns syncLogId (skipped: Meta is not configured)" $([ -n "$LOG" ] && [ "$(body "$R" | json status)" = skipped ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
check "8b sync response contains no raw email/phone" $(! grep -qE '@|[0-9]{10}' <<<"$(body "$R")" && echo 0 || echo 1) "$(body "$R")"
R=$(req "$API/admin/advertising/segments/$SEG/sync-logs" -H "$A"); check "9 sync logs list" $([ "$(body "$R" | json total)" -ge 1 ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/advertising/segments/does-not-exist/sync/META -H "$A"); check "9b sync of unknown segment → 404" $(ok "$(code "$R")" 404) "$(code "$R")"
R=$(req -X POST $API/admin/advertising/segments/$SEG/sync/NOPE -H "$A"); check "9c invalid platform → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
if [ -n "$DATABASE_URL" ] && command -v psql >/dev/null; then
  RAW=$(psql "$DATABASE_URL" -tAc "select count(*) from \"AudienceSyncLog\" where \"errorMessage\" ~ '@'"); check "9d sync logs hold no email addresses" $(ok "$RAW" 0) "$RAW"
fi

# ── activation + selection rules ──
R=$(req -X POST $API/admin/advertising/campaigns/$CP/activate -H "$A"); check "10 activate" $(ok "$(body "$R" | json status)" ACTIVE) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/advertising/campaigns -H "$A" -H "$H" -d '{"name":"empty","objective":"AWARENESS"}'); E=$(body "$R" | json id); R=$(req -X POST $API/admin/advertising/campaigns/$E/activate -H "$A"); check "10b cannot activate without creatives (409)" $(ok "$(code "$R")" 409) "$(code "$R")"
sel() { curl -s "$API/admin/advertising/campaigns/$CP/select-creative?platform=$1&anonymousId=$2" -H "$A" | json creative.id; }
check "11 selector: META → only creative A (B is GOOGLE-only)" $(ok "$(sel META anon-sel-$N)" "$CA") "$(sel META anon-sel-$N)"
check "11b selector: GOOGLE not allowed by campaign platforms → none" $([ -z "$(sel GOOGLE anon-sel-$N)" ] && echo 0 || echo 1) "served on a platform the campaign does not run on"
ANON="anon-freq-$N"
for i in 1 2; do curl -s -X POST $API/analytics/events -H "$H" -d "{\"anonymousId\":\"$ANON\",\"sessionId\":\"s-$N\",\"eventType\":\"CAMPAIGN_IMPRESSION\",\"pageUrl\":\"/\",\"properties\":{\"campaignId\":\"$CP\",\"creativeId\":\"$CA\",\"platform\":\"INTERNAL\"},\"consentGiven\":true}" >/dev/null; done; sleep 2
R=$(req $API/admin/advertising/campaigns/$CP/performance -H "$A"); check "12 impressions counted from CAMPAIGN_IMPRESSION events" $(ok "$(body "$R" | json impressions)" 2) "$(body "$R")"
check "12b frequency cap (2 per 7 days) enforced → none" $([ -z "$(sel INTERNAL $ANON)" ] && echo 0 || echo 1) "cap not enforced"
check "12c a different visitor is still served" $(ok "$(sel INTERNAL anon-other-$N)" "$CA") "$(sel INTERNAL anon-other-$N)"
R=$(req -X POST $API/admin/advertising/campaigns/$CP/exclude-customer -H "$A" -H "$H" -d "{\"anonymousId\":\"anon-other-$N\",\"reason\":\"manual\"}"); check "13 exclude an anonymous ID" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R" | head -c 200)"
check "13b excluded visitor is not served" $([ -z "$(sel INTERNAL anon-other-$N)" ] && echo 0 || echo 1) "exclusion ignored"
R=$(req $API/admin/advertising/campaigns/$CP/exclusions -H "$A"); check "13c exclusions list" $([ "$(body "$R" | python3 -c "import sys,json;print(len(json.load(sys.stdin)))")" -ge 1 ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"

# ── attribution ──
mkcustomer() { # prefix phone-leading-digit
  curl -s -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Attr\",\"lastName\":\"$1\",\"email\":\"attr-$1-$N@example.com\",\"phone\":\"$2$(printf %09d $((N % 1000000000)))\",\"password\":\"Test@123456\",\"marketingConsent\":true}"; }
order() { # token → orderId
  curl -s -X POST $API/cart/items -H "$H" -H "Authorization: Bearer $1" -d "{\"variantId\":\"$VID\",\"quantity\":1}" >/dev/null
  curl -s -X POST $API/orders -H "$H" -H "Authorization: Bearer $1" -d "{\"shippingAddress\":$ADDR,\"billingAddress\":$ADDR}" | json orderId; }
confirm() { curl -s -X PATCH $API/admin/orders/$1/status -H "$A" -H "$H" -d '{"status":"CONFIRMED","note":"phase3 test"}' >/dev/null; }

C1=$(mkcustomer one 9); T1=$(json accessToken <<<"$C1"); CID1=$(json user.id <<<"$C1")
curl -s -X POST $API/analytics/events -H "$H" -H "Authorization: Bearer $T1" -d "{\"anonymousId\":\"anon-c1-$N\",\"sessionId\":\"s1-$N\",\"eventType\":\"CAMPAIGN_CLICK\",\"pageUrl\":\"/products\",\"properties\":{\"campaignId\":\"$CP\",\"creativeId\":\"$CA\",\"platform\":\"META\"},\"consentGiven\":true}" >/dev/null; sleep 2
O1=$(order "$T1"); confirm "$O1"; sleep 2
R=$(req "$API/admin/advertising/attribution?campaignId=$CP" -H "$A"); B=$(body "$R")
check "14 click → confirmed order is attributed LAST_CLICK to the campaign + creative" $(python3 -c "
import sys,json;d=json.loads(sys.argv[1]);r=d['data'][0];assert d['total']==1 and r['attributionModel']=='LAST_CLICK' and r['campaign']['id']=='$CP' and r['creative']['id']=='$CA' and r['platform']=='META' and r['order']['orderNumber']" "$B" 2>/dev/null && echo 0 || echo 1) "$B"
R=$(req $API/admin/advertising/campaigns/$CP/performance -H "$A"); check "14b campaign conversions/revenue/attributedOrders updated" $([ "$(body "$R" | json conversions)" = 1 ] && [ "$(body "$R" | json attributedOrders)" = 1 ] && [ "$(body "$R" | json revenue)" != "0.00" ] && echo 0 || echo 1) "$(body "$R")"
R=$(req $API/admin/advertising/creatives/$CA/performance -H "$A"); check "14c creative conversions updated" $(ok "$(body "$R" | json conversions)" 1) "$(body "$R")"
check "14d purchaser is auto-excluded from the campaign" $([ "$(curl -s $API/admin/advertising/campaigns/$CP/exclusions -H "$A" | python3 -c "import sys,json;print(len([e for e in json.load(sys.stdin) if e['reason']=='purchased' and e['customerId']=='$CID1']))")" = 1 ] && echo 0 || echo 1) "no purchased exclusion"
confirm "$O1"; sleep 1
check "14e re-confirming does not double count (idempotent)" $(ok "$(curl -s "$API/admin/advertising/attribution?campaignId=$CP" -H "$A" | json total)" 1) "duplicate attribution"

C2=$(mkcustomer two 8); T2=$(json accessToken <<<"$C2")
O2=$(order "$T2"); confirm "$O2"; sleep 2
check "15 no click/impression → NO attribution record created" $(ok "$(curl -s "$API/admin/advertising/attribution" -H "$A" | python3 -c "import sys,json;print(len([r for r in json.load(sys.stdin)['data'] if r['orderId']=='$O2']))")" 0) "attribution created without evidence"

C3=$(mkcustomer three 7); T3=$(json accessToken <<<"$C3")
curl -s -X POST $API/analytics/events -H "$H" -H "Authorization: Bearer $T3" -d "{\"anonymousId\":\"anon-c3-$N\",\"sessionId\":\"s3-$N\",\"eventType\":\"CAMPAIGN_IMPRESSION\",\"pageUrl\":\"/\",\"properties\":{\"campaignId\":\"$CP\",\"creativeId\":\"$CB\",\"platform\":\"META\"},\"consentGiven\":true}" >/dev/null; sleep 2
O3=$(order "$T3"); confirm "$O3"; sleep 2
R=$(req "$API/admin/advertising/attribution?campaignId=$CP&platform=META" -H "$A"); check "16 impression only → VIEW_THROUGH attribution" $([ "$(body "$R" | python3 -c "import sys,json;print(len([r for r in json.load(sys.stdin)['data'] if r['orderId']=='$O3' and r['attributionModel']=='VIEW_THROUGH']))")" = 1 ] && echo 0 || echo 1) "$(body "$R" | head -c 300)"

# ── pause / archive / RBAC ──
R=$(req -X POST $API/admin/advertising/campaigns/$CP/pause -H "$A"); check "17 pause" $(ok "$(body "$R" | json status)" PAUSED) "$(code "$R") $(body "$R" | head -c 200)"
check "17b paused campaign serves nothing" $([ -z "$(sel INTERNAL anon-new-$N)" ] && echo 0 || echo 1) "served while paused"
R=$(req -X DELETE $API/admin/advertising/creatives/$CB -H "$A"); R2=$(req $API/admin/advertising/creatives/$CB -H "$A"); check "18 creative soft delete → ARCHIVED" $([ "$(code "$R")" = 200 ] && [ "$(body "$R2" | json status)" = ARCHIVED ] && echo 0 || echo 1) "$(code "$R") $(body "$R2" | head -c 150)"
R=$(req $API/admin/advertising/campaigns); check "19 advertising endpoints require auth (401)" $(ok "$(code "$R")" 401) "$(code "$R")"
echo "---- $PASS passed, $FAIL failed"; exit $FAIL
