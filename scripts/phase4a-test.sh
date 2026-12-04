#!/usr/bin/env bash
# Phase 4 / Step 11 (personalisation engine) test. Needs the API on :3001 (with Redis), DATABASE_URL + psql, and at least two in-stock products.
# Builds its own signal (product views, two confirmed orders), recomputes, then checks the stored scores and the public endpoints. Cleans up.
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
ge() { [ -n "$1" ] && [ "$1" -ge "$2" ] 2>/dev/null && echo 0 || echo 1; }
q() { psql "$DATABASE_URL" -tAc "$1"; }
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
H='Content-Type: application/json'; N=$(date +%s)
ADDR='{"firstName":"Test","lastName":"User","addressLine1":"123 MG Road","city":"Mumbai","state":"Maharashtra","pincode":"400001","country":"IN","phone":"9876543210"}'
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); A="Authorization: Bearer $(body "$R" | json accessToken)"
cleanup() {
  q "delete from \"VisitorEvent\" where \"anonymousId\" like 't4a-%'" >/dev/null
  q "delete from \"VisitorSession\" where \"anonymousId\" like 't4a-%'" >/dev/null
  q "delete from \"RecommendationClick\" where \"anonymousId\" like 't4a-%' or \"customerId\" in (select id from \"Customer\" where email like 't4a-%@example.com')" >/dev/null
  q "delete from \"Banner\" where name like 'T4A %'" >/dev/null
  q "delete from \"CustomerSegment\" where name like 'T4A %'" >/dev/null
  q "delete from \"Customer\" where email like 't4a-%@example.com'" >/dev/null
  curl -s -o /dev/null -X PATCH $API/admin/recommendations/settings -H "$A" -H "$H" -d '{"recommendations.show_on_pdp":true,"recommendations.show_on_cart":true,"recommendations.show_on_homepage":true,"recommendations.show_post_purchase":true,"recommendations.min_score_threshold":0.1}'
}
cleanup
shape_ok() { python3 -c "
import sys,json
d=json.load(sys.stdin); assert isinstance(d,list) and len(d)<=10
for p in d:
  for k in ('id','name','slug','price','image','averageRating','reviewCount'): assert k in p, k
" 2>/dev/null && echo 0 || echo 1; }

# two in-stock products
PRODS=$(curl -s "$API/products?limit=20" | python3 -c "
import sys,json
d=[p for p in json.load(sys.stdin)['data'] if p.get('inStock')]
print(' '.join(p['id']+':'+p['variants'][0]['id'] for p in d[:2]))")
PA=${PRODS%% *}; PB=${PRODS##* }; PAID=${PA%%:*}; VA=${PA##*:}; PBID=${PB%%:*}; VB=${PB##*:}
check "0 fixture: two in-stock products available" $([ -n "$PAID" ] && [ -n "$PBID" ] && [ "$PAID" != "$PBID" ] && echo 0 || echo 1) "products: $PRODS"

# ── admin: auth, recompute, stats, settings ───────────────────────────────────
R=$(req $API/admin/recommendations/stats); check "1 admin stats require auth (401)" $(ok "$(code "$R")" 401) "$(code "$R")"
R=$(req -X POST $API/admin/recommendations/recompute -H "$A"); check "2 POST /admin/recommendations/recompute → {queued:true}" $(ok "$(body "$R" | json queued)" True) "$(code "$R") $(body "$R")"
sleep 4
R=$(req $API/admin/recommendations/stats -H "$A"); B=$(body "$R")
check "3 stats: lastComputedAt set, breakdown has the 4 stored algorithms" $(python3 -c "
import sys,json;d=json.loads(sys.argv[1]);assert d['lastComputedAt'];b=d['algorithmBreakdown'];assert all(k in b for k in ('co_purchase','co_view','same_category','trending'));assert 'clicksLast7Days' in d and 'conversionRate' in d and 'totalScoreRecords' in d" "$B" 2>/dev/null && echo 0 || echo 1) "$B"
R=$(req $API/admin/recommendations/settings -H "$A"); check "4 GET settings returns the five keys" $(python3 -c "
import sys,json;d=json.loads(sys.argv[1]);assert all(k in d for k in ('recommendations.show_on_pdp','recommendations.show_on_cart','recommendations.show_on_homepage','recommendations.show_post_purchase','recommendations.min_score_threshold'))" "$(body "$R")" 2>/dev/null && echo 0 || echo 1) "$(body "$R")"
R=$(req -X PATCH $API/admin/recommendations/settings -H "$A" -H "$H" -d '{"recommendations.show_on_pdp":false,"recommendations.min_score_threshold":0.25}')
check "5 PATCH settings saves" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["recommendations.show_on_pdp"],d["recommendations.min_score_threshold"])')" = "False 0.25" ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"
R=$(req $API/recommendations/settings); check "6 public settings endpoint reflects the change (storefront reads this)" $(ok "$(body "$R" | python3 -c "import sys,json;print(json.load(sys.stdin)['recommendations.show_on_pdp'])")" False) "$(body "$R")"
R=$(req -X PATCH $API/admin/recommendations/settings -H "$A" -H "$H" -d '{"recommendations.min_score_threshold":5}'); check "7 out-of-range threshold → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
req -X PATCH $API/admin/recommendations/settings -H "$A" -H "$H" -d '{"recommendations.show_on_pdp":true,"recommendations.min_score_threshold":0.1}' >/dev/null

# ── signal: 3 sessions view A and B; 2 customers each buy A+B ────────────────
for i in 1 2 3; do for P in $PAID $PBID; do
  curl -s -o /dev/null -X POST $API/analytics/events -H "$H" -d "{\"anonymousId\":\"t4a-anon-$N-$i\",\"sessionId\":\"t4a-sess-$N-$i\",\"eventType\":\"PRODUCT_VIEW\",\"pageUrl\":\"/products/x\",\"productId\":\"$P\",\"consentGiven\":true}"; done; done
mkcustomer() { curl -s -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Reco\",\"lastName\":\"$1\",\"email\":\"t4a-$1-$N@example.com\",\"phone\":\"$2$(printf %09d $((N % 1000000000)))\",\"password\":\"Test@123456\"}"; }
buy() { # token → orderId (both products)
  curl -s -o /dev/null -X POST $API/cart/items -H "$H" -H "Authorization: Bearer $1" -d "{\"variantId\":\"$VA\",\"quantity\":1}"
  curl -s -o /dev/null -X POST $API/cart/items -H "$H" -H "Authorization: Bearer $1" -d "{\"variantId\":\"$VB\",\"quantity\":1}"
  curl -s -X POST $API/orders -H "$H" -H "Authorization: Bearer $1" -d "{\"shippingAddress\":$ADDR,\"billingAddress\":$ADDR}" | json orderId; }
C1=$(mkcustomer one 9); T1=$(json accessToken <<<"$C1"); CID1=$(json user.id <<<"$C1")
C2=$(mkcustomer two 8); T2=$(json accessToken <<<"$C2"); CID2=$(json user.id <<<"$C2")
# a click by customer 1 on product A before they buy it → must be marked converted
curl -s -o /dev/null -X POST $API/recommendations/click -H "$H" -H "Authorization: Bearer $T1" -d "{\"productId\":\"$PAID\",\"algorithm\":\"co_purchase\",\"sourceContext\":\"pdp\"}"; sleep 1
O1=$(buy "$T1"); O2=$(buy "$T2")
check "8 fixture: two orders created" $([ -n "$O1" ] && [ -n "$O2" ] && echo 0 || echo 1) "O1=$O1 O2=$O2"
for O in $O1 $O2; do curl -s -o /dev/null -X PATCH $API/admin/orders/$O/status -H "$A" -H "$H" -d '{"status":"CONFIRMED","note":"phase4a test"}'; done; sleep 2
BEFORE=$(curl -s $API/admin/recommendations/stats -H "$A" | json lastComputedAt)
req -X POST $API/admin/recommendations/recompute -H "$A" >/dev/null
for i in $(seq 1 30); do NOW=$(curl -s $API/admin/recommendations/stats -H "$A" | json lastComputedAt); [ "$NOW" != "$BEFORE" ] && break; sleep 1; done
check "9 recompute job ran (lastComputedAt advanced)" $([ "$NOW" != "$BEFORE" ] && echo 0 || echo 1) "before=$BEFORE now=$NOW"
check "10 CO_PURCHASE stored for the pair, score = shared/sqrt(a*b) (≥ 0.99 for two shared orders)" $(ge "$(q "select count(*) from \"ProductRecommendationScore\" where algorithm='co_purchase' and \"sourceProductId\"='$PAID' and \"targetProductId\"='$PBID' and score >= 0.99 - 0.0")" 1) "$(q "select score from \"ProductRecommendationScore\" where algorithm='co_purchase'")"
check "11 CO_VIEW stored (3 shared sessions)" $(ge "$(q "select count(*) from \"ProductRecommendationScore\" where algorithm='co_view' and \"sourceProductId\"='$PAID' and \"targetProductId\"='$PBID'")" 1) "no co_view row"
check "12 TRENDING stored under the __global__ source" $(ge "$(q "select count(*) from \"ProductRecommendationScore\" where algorithm='trending' and \"sourceProductId\"='__global__'")" 1) "no trending rows"

# ── public endpoints ──────────────────────────────────────────────────────────
R=$(req $API/recommendations/trending); check "13 GET /recommendations/trending → valid product-card array (≤10)" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | shape_ok)" = 0 ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
R=$(req $API/recommendations/for-you); check "14 for-you (anonymous) → trending array" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | shape_ok)" = 0 ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
R=$(req $API/recommendations/for-you -H "Authorization: Bearer $T1"); check "15 for-you (customer) → valid array, never an already-bought product" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | shape_ok)" = 0 ] && [ "$(body "$R" | python3 -c "import sys,json;print(len([p for p in json.load(sys.stdin) if p['id'] in ('$PAID','$PBID') and p['algorithm']=='personal']))")" = 0 ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
R=$(req $API/products/$PAID/bought-together); check "16 bought-together for A contains B (co_purchase)" $(ok "$(body "$R" | python3 -c "import sys,json;print(any(p['id']=='$PBID' and p['algorithm']=='co_purchase' for p in json.load(sys.stdin)))")" True) "$(body "$R" | head -c 200)"
check "16b …and never contains the source product" $(ok "$(body "$R" | python3 -c "import sys,json;print(any(p['id']=='$PAID' for p in json.load(sys.stdin)))")" False) ""
R=$(req $API/products/$PAID/similar); check "17 similar for A is a valid array, without A itself, ≤8" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | shape_ok)" = 0 ] && [ "$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(len(d)<=8 and not any(p['id']=='$PAID' for p in d))")" = True ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
R=$(req $API/products/$PAID/similar); check "17b similar includes B via co_view" $(ok "$(body "$R" | python3 -c "import sys,json;print(any(p['id']=='$PBID' for p in json.load(sys.stdin)))")" True) "$(body "$R" | head -c 200)"
R=$(req "$API/cart/recommendations?productIds=$PAID"); check "18 cart recs for [A] suggest B" $(ok "$(body "$R" | python3 -c "import sys,json;print(any(p['id']=='$PBID' for p in json.load(sys.stdin)))")" True) "$(body "$R" | head -c 200)"
R=$(req "$API/cart/recommendations?productIds=$PAID,$PBID"); check "18b cart recs exclude items already in the cart" $(ok "$(body "$R" | python3 -c "import sys,json;print(any(p['id'] in ('$PAID','$PBID') for p in json.load(sys.stdin)))")" False) "$(body "$R" | head -c 200)"
R=$(req "$API/cart/recommendations?productIds=nope,x"); check "19 garbage ids / unknown product → [] (never 500)" $([ "$(code "$R")" = 200 ] && [ "$(body "$R")" = "[]" ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"
R=$(req $API/products/does-not-exist/similar); check "19b similar for an unknown product → [] (never 500)" $([ "$(code "$R")" = 200 ] && [ "$(body "$R")" = "[]" ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"
R=$(req "$API/cart/recommendations"); check "19c cart recs with no ids → []" $([ "$(code "$R")" = 200 ] && [ "$(body "$R")" = "[]" ] && echo 0 || echo 1) "$(code "$R")"

# out-of-stock products are never recommended
q "update \"Inventory\" set \"reservedQuantity\" = quantity where \"variantId\" in (select id from \"ProductVariant\" where \"productId\"='$PBID')" >/dev/null
redis-cli del "reco:boughttogether:$PAID" >/dev/null 2>&1
R=$(req $API/products/$PAID/bought-together); check "20 out-of-stock products are filtered out" $(ok "$(body "$R" | python3 -c "import sys,json;print(any(p['id']=='$PBID' for p in json.load(sys.stdin)))")" False) "$(body "$R" | head -c 200)"
q "update \"Inventory\" set \"reservedQuantity\" = 0 where \"variantId\" in (select id from \"ProductVariant\" where \"productId\"='$PBID')" >/dev/null
redis-cli del "reco:boughttogether:$PAID" >/dev/null 2>&1

# ── click tracking ────────────────────────────────────────────────────────────
R=$(req -X POST $API/recommendations/click -H "$H" -H "X-Anonymous-ID: t4a-anon-click-$N" -d "{\"productId\":\"$PAID\",\"algorithm\":\"trending\",\"sourceContext\":\"homepage\"}"); check "21 POST /recommendations/click → 200" $(ok "$(code "$R")" 200) "$(code "$R")"
sleep 1; check "21b click stored with the anonymous id" $(ok "$(q "select count(*) from \"RecommendationClick\" where \"anonymousId\"='t4a-anon-click-$N' and algorithm='trending' and \"sourceContext\"='homepage'")" 1) "not stored"
R=$(req -X POST $API/recommendations/click -H "$H" -d '{"garbage":true}'); check "22 malformed click still returns 200 (fire-and-forget)" $(ok "$(code "$R")" 200) "$(code "$R")"
check "23 a click followed by a confirmed purchase of that product is marked converted" $(ok "$(q "select count(*) from \"RecommendationClick\" where \"customerId\"='$CID1' and \"productId\"='$PAID' and converted")" 1) "not converted"
R=$(req $API/admin/recommendations/stats -H "$A"); check "24 stats count the clicks" $(ge "$(body "$R" | json clicksLast7Days)" 2) "$(body "$R" | head -c 300)"

# ── banner targeting ──────────────────────────────────────────────────────────
R=$(req -X POST $API/admin/segments -H "$A" -H "$H" -d "{\"name\":\"T4A seg $N\",\"rules\":{\"operator\":\"AND\",\"conditions\":[{\"type\":\"marketing_consent\",\"value\":true}]}}"); SEG=$(body "$R" | json id)
q "insert into \"CustomerSegmentMembership\"(\"customerId\",\"segmentId\") values ('$CID1','$SEG')" >/dev/null
IMG='https://example.com/banner.png'
R=$(req -X POST $API/admin/cms/banners -H "$A" -H "$H" -d "{\"name\":\"T4A general $N\",\"imageUrl\":\"$IMG\",\"sortOrder\":0}"); BG=$(body "$R" | json id)
R=$(req -X POST $API/admin/cms/banners -H "$A" -H "$H" -d "{\"name\":\"T4A targeted $N\",\"imageUrl\":\"$IMG\",\"sortOrder\":5,\"targetSegmentId\":\"$SEG\"}"); BT=$(body "$R" | json id)
check "25 banner can be created with a targetSegmentId" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | json targetSegmentId)" = "$SEG" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/cms/banners -H "$A" -H "$H" -d "{\"name\":\"T4A bad $N\",\"imageUrl\":\"$IMG\",\"targetSegmentId\":\"no-such-segment\"}"); check "26 unknown target segment → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
names() { python3 -c "import sys,json;print(','.join(b['name'] for b in json.load(sys.stdin) if b['name'].startswith('T4A ')))"; }
R=$(req $API/cms/banners); check "27 anonymous: only the untargeted banner" $(ok "$(body "$R" | names)" "T4A general $N") "$(body "$R" | names)"
R=$(req $API/cms/banners -H "Authorization: Bearer $T1"); check "28 member of the segment: targeted banner first, then general" $(ok "$(body "$R" | names)" "T4A targeted $N,T4A general $N") "$(body "$R" | names)"
R=$(req $API/cms/banners -H "Authorization: Bearer $T2"); check "29 customer outside the segment: only the untargeted banner" $(ok "$(body "$R" | names)" "T4A general $N") "$(body "$R" | names)"
R=$(req $API/cms/homepage -H "Authorization: Bearer $T1"); check "30 /cms/homepage banners are personalised too" $(ok "$(body "$R" | python3 -c "import sys,json;print(','.join(b['name'] for b in json.load(sys.stdin)['banners'] if b['name'].startswith('T4A ')))")" "T4A targeted $N,T4A general $N") "$(body "$R" | head -c 200)"
R=$(req -X PATCH $API/admin/cms/banners/$BT -H "$A" -H "$H" -d '{"targetSegmentId":null}'); check "31 clearing the target (All visitors) makes it public" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req $API/cms/banners); check "31b anonymous now sees both banners" $(ok "$(body "$R" | names | tr ',' '\n' | sort | tr '\n' ',')" "T4A general $N,T4A targeted $N,") "$(body "$R" | names)"

cleanup
echo; echo "Passed: $PASS  Failed: $FAIL"; [ "$FAIL" = 0 ]
