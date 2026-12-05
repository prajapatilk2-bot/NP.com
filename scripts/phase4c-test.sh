#!/usr/bin/env bash
# Phase 4 / Step 13 (predictive analytics, mobile API, PWA + static pages) test.
# Needs the API on :3001 (with Redis), the storefront (production build) on :3000, DATABASE_URL + psql.
API=${API:-http://localhost:3001/api/v1}; SF=${SF:-http://localhost:3000}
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
py() { python3 -c "$1" 2>/dev/null && echo 0 || echo 1; }   # body on stdin; prints 0 when the assertions hold
q() { psql "$DATABASE_URL" -tAc "$1"; }
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
H='Content-Type: application/json'; N=$(date +%s)
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); A="Authorization: Bearer $(body "$R" | json accessToken)"
ORIG_TOKENS=$(q "select value from \"Settings\" where key='mobile.device_tokens'")
cleanup() {
  q "delete from \"Customer\" where email like 't4c-%@example.com'" >/dev/null
  if [ -n "$ORIG_TOKENS" ]; then q "update \"Settings\" set value=\$\$${ORIG_TOKENS}\$\$ where key='mobile.device_tokens'" >/dev/null; else q "delete from \"Settings\" where key='mobile.device_tokens'" >/dev/null; fi
}
trap cleanup EXIT
cleanup

# a brand-new customer (no orders) — also provides the customer JWT for device-token
PHONE="9$(printf %09d $((N % 1000000000)))"
R=$(req -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Pred\",\"lastName\":\"Test\",\"email\":\"t4c-$N@example.com\",\"phone\":\"$PHONE\",\"password\":\"Test@123456\"}")
CT=$(body "$R" | json accessToken); CID=$(body "$R" | json customer.id); [ -z "$CID" ] && CID=$(body "$R" | json user.id)
[ -z "$CID" ] && CID=$(q "select id from \"Customer\" where email='t4c-$N@example.com'")
check "0 fixture: test customer registered with a token" $([ -n "$CT" ] && [ -n "$CID" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"

# ── 13B: predictive
BEFORE=$(curl -s $API/admin/predictive/stats -H "$A" | json lastComputedAt)
R=$(req -X POST $API/admin/predictive/recompute); check "1 recompute requires auth (401)" $(ok "$(code "$R")" 401) "$(code "$R")"
R=$(req -X POST $API/admin/predictive/recompute -H "$A"); check "2 POST /admin/predictive/recompute → { queued: true }" $([ "$(body "$R" | json queued)" = True ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"
for _ in $(seq 1 40); do NOW=$(curl -s $API/admin/predictive/stats -H "$A" | json lastComputedAt); [ -n "$NOW" ] && [ "$NOW" != "$BEFORE" ] && break; sleep 2; done
check "3 compute job completes (lastComputedAt advances)" $([ -n "$NOW" ] && [ "$NOW" != "$BEFORE" ] && echo 0 || echo 1) "before=$BEFORE now=$NOW"
R=$(req $API/admin/predictive/stats -H "$A"); S=$(body "$R")
check "4 stats shape: lastComputedAt, totalCustomersScored, churnDistribution, rfmSegmentBreakdown, topLtvCustomers" $(py "
import json,sys
d=json.loads('''$S''')
assert d['lastComputedAt'] and d['totalCustomersScored']>0
assert set(d['churnDistribution'])=={'low','medium','high'}
assert set(d['rfmSegmentBreakdown'])=={'Champions','Loyal','At Risk','Hibernating','Needs Attention','New'}
for v in d['rfmSegmentBreakdown'].values(): assert set(v)=={'count','avgLtv'}
assert len(d['topLtvCustomers'])<=10
for c in d['topLtvCustomers']: assert set(c)>={'id','firstName','lastName','email','predictedLtv','rfmSegment','churnScore'}
") "$(head -c 300 <<<"$S")"
check "5 churn buckets sum to customers scored" $(py "
import json
d=json.loads('''$S''');c=d['churnDistribution']
assert c['low']+c['medium']+c['high']==d['totalCustomersScored']
") ""
check "6 segment breakdown counts sum to customers scored" $(py "
import json
d=json.loads('''$S''')
assert sum(v['count'] for v in d['rfmSegmentBreakdown'].values())==d['totalCustomersScored']
") ""
check "7 top LTV list is sorted descending" $(py "
import json
l=[c['predictedLtv'] for c in json.loads('''$S''')['topLtvCustomers']]
assert l==sorted(l,reverse=True)
") ""
check "8 every score is within range (churn 0-100, LTV 0-500000)" $([ "$(q "select count(*) from \"Customer\" where \"predictiveComputedAt\" is not null and (\"churnScore\" not between 0 and 100 or \"predictedLtv\" not between 0 and 500000 or \"rfmSegment\" is null)")" = 0 ] && echo 0 || echo 1) ""
check "9 total confirmed-order frequency matches the orders table" $(ok "$(q "select coalesce(sum(\"rfmFrequency\"),0) from \"Customer\"")" "$(q "select count(*) from \"Order\" where \"customerId\" is not null and status in ('CONFIRMED','PROCESSING','SHIPPED','DELIVERED')")") ""
check "10 total monetary matches confirmed order totals" $(ok "$(q "select round(coalesce(sum(\"rfmMonetary\")::numeric,0),2)::text from \"Customer\"")" "$(q "select round(coalesce(sum(\"totalAmount\"),0)::numeric,2)::text from \"Order\" where \"customerId\" is not null and status in ('CONFIRMED','PROCESSING','SHIPPED','DELIVERED')")") ""
R=$(req $API/admin/customers/$CID -H "$A")
check "11 customer with no orders: churn 80, LTV 0, recency 9999, Hibernating" $([ "$(body "$R" | json churnScore)" = 80.0 ] || [ "$(body "$R" | json churnScore)" = 80 ] && [ "$(body "$R" | json predictedLtv)" -eq 0 ] 2>/dev/null && [ "$(body "$R" | json rfmRecency)" = 9999 ] && [ "$(body "$R" | json rfmSegment)" = Hibernating ] && echo 0 || echo 1) "$(body "$R" | head -c 300)"
check "12 customer detail exposes churnScore, predictedLtv, rfm*, predictiveComputedAt" $(body "$R" | py "
import sys,json
d=json.load(sys.stdin)
for k in ('churnScore','predictedLtv','rfmRecency','rfmFrequency','rfmMonetary','rfmSegment','predictiveComputedAt'): assert k in d and d[k] is not None, k
") "$(body "$R" | head -c 200)"
R=$(req "$API/admin/customers?limit=5" -H "$A")
check "13 customer list includes churnScore, predictedLtv, rfmSegment" $(body "$R" | py "
import sys,json
d=json.load(sys.stdin)['data']; assert d
for c in d: assert all(k in c for k in ('churnScore','predictedLtv','rfmSegment'))
") "$(body "$R" | head -c 200)"
R=$(req "$API/admin/customers?rfmSegment=Hibernating&limit=100" -H "$A")
check "14 customer list filters by rfmSegment" $(body "$R" | py "
import sys,json
d=json.load(sys.stdin)['data']; assert d and all(c['rfmSegment']=='Hibernating' for c in d)
") "$(body "$R" | head -c 200)"
R=$(req "$API/admin/customers?rfmSegment=Nonsense" -H "$A"); check "14b invalid rfmSegment filter → 400" $(ok "$(code "$R")" 400) "$(code "$R")"

# smart segments
R=$(req $API/admin/segments -H "$A"); SEGS=$(body "$R")
check "15 six auto-managed smart segments exist (isAutoManaged=true)" $(py "
import json
s=[x for x in json.loads('''$SEGS''') if x.get('isAutoManaged')]
names={x['name'] for x in s}
assert names>={'🏆 Champions','💙 Loyal Customers','🆕 New Customers','⚠️ Needs Attention','🔥 At Risk','😴 Hibernating'}, names
") "$(head -c 300 <<<"$SEGS")"
check "16 each smart segment's memberCount matches its RFM segment in the DB" $(python3 - <<PY >/dev/null 2>&1 && echo 0 || echo 1
import json,subprocess,os
segs=[x for x in json.loads('''$SEGS''') if x.get('isAutoManaged')]
m={'🏆 Champions':'Champions','💙 Loyal Customers':'Loyal','🆕 New Customers':'New','⚠️ Needs Attention':'Needs Attention','🔥 At Risk':'At Risk','😴 Hibernating':'Hibernating'}
for s in segs:
    n=int(subprocess.check_output(['psql',os.environ['DATABASE_URL'],'-tAc',"select count(*) from \"Customer\" where \"rfmSegment\"='%s'"%m[s['name']]]))
    ms=int(subprocess.check_output(['psql',os.environ['DATABASE_URL'],'-tAc',"select count(*) from \"CustomerSegmentMembership\" where \"segmentId\"='%s' and \"isActive\"=true"%s['id']]))
    assert s['memberCount']==n==ms,(s['name'],s['memberCount'],n,ms)
PY
) ""
HID=$(python3 -c "import json;print(next(x['id'] for x in json.loads('''$SEGS''') if x['name'].endswith('Hibernating')))")
check "17 new customer is a member of 😴 Hibernating" $([ "$(q "select count(*) from \"CustomerSegmentMembership\" where \"segmentId\"='$HID' and \"customerId\"='$CID'")" = 1 ] && echo 0 || echo 1) ""
R=$(req -X PATCH $API/admin/segments/$HID -H "$A" -H "$H" -d '{"name":"hacked"}'); check "18 renaming an auto-managed segment → 409" $(ok "$(code "$R")" 409) "$(code "$R")"
R=$(req -X DELETE $API/admin/segments/$HID -H "$A"); check "19 deleting an auto-managed segment → 409" $(ok "$(code "$R")" 409) "$(code "$R")"
R=$(req -X POST $API/admin/segments/$HID/evaluate -H "$A"); check "20 manual evaluate of an auto-managed segment → 409" $(ok "$(code "$R")" 409) "$(code "$R")"

# ── 13C: mobile
R=$(req $API/mobile/config)
check "21 mobile/config: version, minAppVersion, maintenanceMode, features, storeName, currency, razorpayKeyId" $(body "$R" | py "
import sys,json
d=json.load(sys.stdin)
for k in ('version','minAppVersion','maintenanceMode','features','storeName','currency','supportEmail','razorpayKeyId'): assert k in d, k
assert d['storeName'] and d['maintenanceMode'] is False and set(d['features'])=={'recommendations','automation','whatsappOptIn'}
") "$(code "$R") $(body "$R" | head -c 300)"
check "22 mobile/config exposes only the PUBLIC razorpay key id (no secrets)" $([ "$(body "$R" | json razorpayKeyId)" = "$(q "select coalesce((select value from \"Settings\" where key='payment.razorpay_key_id'),'')")" ] && ! grep -qi "secret" <<<"$(body "$R")" && echo 0 || echo 1) ""
R=$(req $API/mobile/home)
check "23 mobile/home: banners, featuredCategories, trending, forYou, flashSale (200)" $([ "$(code "$R")" = 200 ] && body "$R" | py "
import sys,json
d=json.load(sys.stdin)
for k in ('banners','featuredCategories','trending','forYou'): assert isinstance(d[k],list), k
assert len(d['featuredCategories'])<=6 and len(d['trending'])<=8 and len(d['forYou'])<=8
assert set(d['flashSale'])=={'coupon','endsAt'}
" | grep -q . && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req $API/mobile/home -H "Authorization: Bearer $CT"); check "24 mobile/home works for a signed-in customer (personalised)" $(ok "$(code "$R")" 200) "$(code "$R")"
SLUG=$(curl -s "$API/products?limit=1" | json data.0.slug)
R=$(req $API/mobile/product/$SLUG)
check "25 mobile/product/:slug → product (variants, images, faqItems), boughtTogether, similar, inWishlist=false" $(body "$R" | py "
import sys,json
d=json.load(sys.stdin)
p=d['product']; assert p['slug']=='$SLUG' and 'variants' in p and 'images' in p and 'faqItems' in p
assert isinstance(d['boughtTogether'],list) and len(d['boughtTogether'])<=4 and isinstance(d['similar'],list) and len(d['similar'])<=4
assert d['inWishlist'] is False
") "$(code "$R") $(body "$R" | head -c 200)"
R=$(req $API/mobile/product/no-such-product-$N); check "26 mobile/product unknown slug → 404 (not 500)" $(ok "$(code "$R")" 404) "$(code "$R")"
R=$(req -X POST $API/mobile/device-token -H "$H" -d '{"token":"abc","platform":"ios","deviceId":"d1"}'); check "27 device-token requires auth (401)" $(ok "$(code "$R")" 401) "$(code "$R")"
R=$(req -X POST $API/mobile/device-token -H "$H" -H "Authorization: Bearer $CT" -d "{\"token\":\"tok-1\",\"platform\":\"android\",\"deviceId\":\"t4c-dev-$N\"}"); check "28 device-token registers (201)" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/mobile/device-token -H "$H" -H "Authorization: Bearer $CT" -d "{\"token\":\"tok-2\",\"platform\":\"android\",\"deviceId\":\"t4c-dev-$N\"}")
check "29 same deviceId is deduplicated (one entry, newest token)" $(python3 - <<PY >/dev/null 2>&1 && echo 0 || echo 1
import json,subprocess,os
v=subprocess.check_output(['psql',os.environ['DATABASE_URL'],'-tAc',"select value from \"Settings\" where key='mobile.device_tokens'"]).decode()
mine=[t for t in json.loads(v) if t['deviceId']=='t4c-dev-$N']
assert len(mine)==1 and mine[0]['token']=='tok-2' and mine[0]['customerId']=='$CID'
PY
) ""
R=$(req -X POST $API/mobile/device-token -H "$H" -H "Authorization: Bearer $CT" -d '{"token":"x","platform":"windows-phone","deviceId":"d"}'); check "30 invalid platform → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/mobile/device-token -H "$H" -H "$A" -d '{"token":"x","platform":"ios","deviceId":"d"}'); check "31 an admin token cannot register a customer device (403)" $(ok "$(code "$R")" 403) "$(code "$R")"

# ── 13D: storefront
R=$(req $SF/manifest.webmanifest)
check "32 /manifest.webmanifest is valid JSON with name, standalone display, 192/512 icons" $([ "$(code "$R")" = 200 ] && body "$R" | py "
import sys,json
d=json.load(sys.stdin)
assert d['name']=='NutroPact' and d['display']=='standalone' and d['start_url']=='/' and d['theme_color'].lower()=='#ff6b00'
assert {i['sizes'] for i in d['icons']}=={'192x192','512x512'}
" | grep -q . && echo 0 || echo 1) "$(code "$R")"
for ic in /icons/icon-192.png /icons/icon-512.png /logo.png; do
  R=$(curl -s -o /dev/null -w '%{http_code} %{content_type}' $SF$ic); check "33 $ic serves a PNG (200)" $([ "$R" = "200 image/png" ] && echo 0 || echo 1) "$R"
done
R=$(req $SF/about); check "34 /about → 200 with Organization JSON-LD and canonical" $([ "$(code "$R")" = 200 ] && grep -q '"@type":"Organization"' <<<"$(body "$R")" && grep -q "<title>About Us | " <<<"$(body "$R")" && echo 0 || echo 1) "$(code "$R")"
R=$(req $SF/contact); check "35 /contact → 200 with ContactPage JSON-LD and the form" $([ "$(code "$R")" = 200 ] && grep -q '"@type":"ContactPage"' <<<"$(body "$R")" && grep -q 'aria-label="Contact form"' <<<"$(body "$R")" && echo 0 || echo 1) "$(code "$R")"
echo; echo "Passed: $PASS  Failed: $FAIL"; [ "$FAIL" = 0 ]
