#!/usr/bin/env bash
# Marketing & content suite test: Google Shopping + Pinterest feeds, Pinterest integration config, blog (CRUD + imports),
# reviews (moderation + rating recalculation), sleeping ads (CRUD, serving, tracking), UTM capture on orders, storefront/admin pages.
# Needs: API on :3001, DATABASE_URL, psql, python3, node (playwright). Storefront (:3000) and admin (:3002) running for the page checks.
API=${API:-http://localhost:3001/api/v1}; SF=${SF:-http://localhost:3000}; AD=${AD:-http://localhost:3002}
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
py() { python3 -c "$1" 2>/dev/null && echo 0 || echo 1; }
q() { psql "$DATABASE_URL" -tAc "$1"; }
waitq() { local want="$2" got=""; for _ in $(seq 1 30); do got=$(q "$1" | head -1); [ "$got" = "$want" ] && echo "$got" && return; sleep 1; done; echo "$got"; }
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
H='Content-Type: application/json'; N=$(date +%s); SCR=$(mktemp -d)
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); A="Authorization: Bearer $(body "$R" | json accessToken)"
SLUG=nutropact-whey-protein-gold
PID=$(q "select id from \"Product\" where slug='$SLUG'"); VID=$(q "select id from \"ProductVariant\" where \"productId\"='$PID' and \"isActive\" order by \"createdAt\" limit 1")
ORIG_RC=$(q "select \"reviewCount\" from \"Product\" where id='$PID'"); ORIG_AR=$(q "select coalesce(\"averageRating\"::text,'NULL') from \"Product\" where id='$PID'")
ADDR() { echo "{\"firstName\":\"Test\",\"lastName\":\"User\",\"addressLine1\":\"1 MG Road\",\"city\":\"Mumbai\",\"state\":\"Maharashtra\",\"pincode\":\"400001\",\"country\":\"IN\",\"phone\":\"$1\"}"; }
cleanup() {
  for O in $(q "select id from \"Order\" where \"guestEmail\" like 'tmk-%@example.com' or \"customerId\" in (select id from \"Customer\" where email like 'tmk-%@example.com')"); do
    curl -s -X PATCH $API/admin/orders/$O/status -H "$A" -H "$H" -d '{"status":"CANCELLED","note":"marketing test"}' >/dev/null; done
  q "delete from \"ProductReview\" where \"productId\"='$PID' and (\"customerId\" in (select id from \"Customer\" where email like 'tmk-%@example.com'))" >/dev/null
  q "delete from \"BlogPost\" where title like 'T-MK%' or slug like 't-mk%' or title in ('Hello','Imported Guide')" >/dev/null
  q "delete from \"SleepingAd\" where name like 'T-MK%'" >/dev/null
  q "delete from \"Settings\" where key like 'integration.pinterest_%'" >/dev/null
  q "update \"Product\" set \"reviewCount\"=$ORIG_RC, \"averageRating\"=$([ "$ORIG_AR" = NULL ] && echo NULL || echo "$ORIG_AR") where id='$PID'" >/dev/null
  rm -rf "$SCR"
}
trap cleanup EXIT

# ───────── feeds ─────────
R=$(req $API/feeds/google-shopping.xml); echo "$(body "$R")" > $SCR/gs.xml
check "1 google-shopping.xml → 200 application/xml" $([ "$(code "$R")" = 200 ] && curl -sI $API/feeds/google-shopping.xml | tr -d '\r' | grep -qi '^content-type: application/xml' && echo 0 || echo 1) "$(code "$R")"
check "2 feed is valid RSS 2.0 XML with the g: namespace and a NutroPact channel" $(py "
import xml.etree.ElementTree as ET
t=ET.parse('$SCR/gs.xml').getroot(); assert t.tag=='rss' and t.attrib['version']=='2.0'
ch=t.find('channel'); assert ch.find('title').text=='NutroPact' and ch.find('link').text
assert 'http://base.google.com/ns/1.0' in open('$SCR/gs.xml').read()") "xml"
check "3 every item has g:id {productId}_{variantId}, INR price, in stock, brand NutroPact, category 5765" $(py "
import xml.etree.ElementTree as ET
g='{http://base.google.com/ns/1.0}'
items=ET.parse('$SCR/gs.xml').getroot().findall('channel/item'); assert items
for i in items:
  gid=i.find(g+'id').text; assert '_' in gid and gid.startswith(i.find(g+'item_group_id').text+'_')
  assert i.find(g+'price').text.endswith(' INR') and i.find(g+'availability').text=='in stock'
  assert i.find(g+'brand').text=='NutroPact' and i.find(g+'google_product_category').text=='5765' and i.find(g+'condition').text=='new'
  assert i.find(g+'identifier_exists').text=='no' and i.find(g+'shipping/'+g+'country').text=='IN' and i.find(g+'shipping/'+g+'price').text=='0 INR'
  assert i.find('link').text.endswith('/products/') or '/products/' in i.find('link').text") "item shape"
ITEMS=$(python3 -c "import xml.etree.ElementTree as ET;print(len(ET.parse('$SCR/gs.xml').getroot().findall('channel/item')))")
check "4 feed only lists variants that are active and in stock (item count = DB count)" $(ok "$ITEMS" "$(q "select count(*) from \"ProductVariant\" v join \"Product\" p on p.id=v.\"productId\" where v.\"isActive\" and p.\"isActive\" and (select coalesce(sum(quantity-\"reservedQuantity\"),0) from \"Inventory\" i where i.\"variantId\"=v.id)>0")") "feed=$ITEMS (cached feed? 1h TTL)"
R=$(req $API/feeds/google-shopping.json); check "5 google-shopping.json → {items:[…]}" $(ok "$(code "$R")$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(len(d['items'])>0)")" "200True") "$(code "$R")"
R=$(req $API/feeds/pinterest-catalog.json); echo "$(body "$R")" > $SCR/pin.json
check "6 pinterest-catalog.json valid JSON with items" $(ok "$(code "$R")$(py "
import json;d=json.load(open('$SCR/pin.json'));assert len(d['items'])>0")" "2000") "$(code "$R")"
check "7 pinterest items: link, INR price, availability, brand, category 5765, item_group_id, ≤4 extra images" $(py "
import json
for i in json.load(open('$SCR/pin.json'))['items']:
  assert '/products/' in i['link'] and i['price'].endswith(' INR') and i['availability'] in ('in stock','out of stock')
  assert i['brand']=='NutroPact' and i['google_product_category']=='5765' and i['item_group_id']==i['id'] and i['condition']=='new'
  assert len(i['additional_image_link'])<=4 and len(i['description'])<=500") "shape"

# ───────── pinterest integration ─────────
R=$(req -X PATCH $API/admin/settings -H "$A" -H "$H" -d '{"integration.pinterest_pixel_id":"2612345678901","integration.pinterest_access_token":"FAKE_PIN_TOKEN_abcdefghijklmnop","integration.pinterest_ad_account_id":"549755885175","integration.pinterest_app_secret":"FAKE_PIN_SECRET_abcdefghij"}')
check "8 save Pinterest settings (200)" $(ok "$(code "$R")" 200) "$(code "$R") $(body "$R" | head -c 200)"
check "9 Pinterest token + app secret are masked, pixel id is not" $(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);assert d['integration.pinterest_access_token'].startswith('••••') and 'FAKE_PIN' not in d['integration.pinterest_access_token'] and d['integration.pinterest_app_secret'].startswith('••••') and 'FAKE_PIN' not in d['integration.pinterest_app_secret'] and d['integration.pinterest_pixel_id']=='2612345678901'" 2>/dev/null && echo 0 || echo 1) "$(body "$R" | head -c 300)"
R=$(req $API/admin/integrations/status -H "$A"); check "10 integrations status lists pinterest as configured" $(ok "$(body "$R" | json pinterest.configured)" True) "$(body "$R" | head -c 300)"
R=$(req -X POST $API/admin/integrations/pinterest/test -H "$A"); check "11 POST /integrations/pinterest/test answers 200 with a result (network failure is reported, not thrown)" $(ok "$(code "$R")$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print('success' in d)")" "200True") "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/integrations/nope/test -H "$A"); check "12 unknown platform → 400" $(ok "$(code "$R")" 400) "$(code "$R")"

# ───────── blog ─────────
R=$(req -X POST $API/admin/blog -H "$A" -H "$H" -d "{\"title\":\"T-MK Post $N\",\"excerpt\":\"x\",\"tags\":[\"guide\"],\"content\":{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\",\"content\":[{\"type\":\"text\",\"text\":\"Hello world\"}]}]},\"contentHtml\":\"<p>Hello world</p><script>alert(1)</script>\"}")
BID=$(body "$R" | json id); BSLUG=$(body "$R" | json slug)
check "13 POST /admin/blog → 201 DRAFT with an auto-generated slug" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | json status)" = DRAFT ] && [ "$BSLUG" = "t-mk-post-$N" ] && echo 0 || echo 1) "$(code "$R") $BSLUG"
check "14 stored HTML is sanitized (no <script>)" $(ok "$(q "select position('<script' in \"contentHtml\") from \"BlogPost\" where id='$BID'")" 0) "script kept"
R=$(req $API/blog); check "15 GET /blog is an array-bearing page and hides drafts" $(ok "$(code "$R")$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(isinstance(d['data'],list) and all(p['slug']!='$BSLUG' for p in d['data']))")" "200True") "$(code "$R")"
R=$(req $API/blog/$BSLUG); check "16 a draft is not publicly readable (404)" $(ok "$(code "$R")" 404) "$(code "$R")"
R=$(req -X PATCH $API/admin/blog/$BID -H "$A" -H "$H" -d '{"status":"PUBLISHED","metaTitle":"T","faqItems":[{"question":"Q?","answer":"A."}]}')
check "17 publish sets publishedAt" $([ "$(code "$R")" = 200 ] && [ -n "$(body "$R" | json publishedAt)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req "$API/blog?tag=guide"); check "18 published post is listed (no content in list payload)" $(ok "$(body "$R" | python3 -c "
import sys,json;d=json.load(sys.stdin);p=[x for x in d['data'] if x['slug']=='$BSLUG'];print(len(p)==1 and 'content' not in p[0] and 'contentHtml' not in p[0])")" True) "$(body "$R" | head -c 200)"
R=$(req $API/blog/$BSLUG); check "19 GET /blog/:slug returns full post with contentHtml + faqItems" $(ok "$(code "$R")$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(bool(d['contentHtml']) and len(d['faqItems'])==1)")" "200True") "$(code "$R")"
check "20 view counter incremented in the background" $(ok "$(waitq "select \"viewCount\" from \"BlogPost\" where id='$BID'" 1)" 1) "viewCount"
R=$(req -X POST $API/admin/blog/import -H "$A" -H "$H" -d '{"source":"markdown","content":"# Hello\n\nWorld\n\n1. one\n2. two"}')
IMP=$(body "$R" | json id)
check "21 markdown import → 201 DRAFT titled from the # heading, TipTap JSON + HTML" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | json status)" = DRAFT ] && [ "$(body "$R" | json title)" = Hello ] && [ "$(body "$R" | json source)" = markdown ] && [ "$(body "$R" | json content.type)" = doc ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/blog/import -H "$A" -H "$H" -d '{"source":"wordpress","url":"http://127.0.0.1:1/nope"}'); check "22 failing WordPress import → 422 with a message (no crash)" $({ [ "$(code "$R")" = 422 ] || [ "$(code "$R")" = 400 ]; } && [ -n "$(body "$R" | json error.message)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/blog/import -H "$A" -H "$H" -d '{"source":"notion"}'); check "23 Notion import without key/page → 422" $(ok "$(code "$R")" 422) "$(code "$R")"
R=$(req -X POST $API/admin/blog/import -H "$A" -H "$H" -d '{"source":"markdown","content":"   "}'); check "24 empty markdown → 422" $(ok "$(code "$R")" 422) "$(code "$R")"
check "25 imports are never auto-published" $(ok "$(q "select count(*) from \"BlogPost\" where source in ('markdown','notion','wordpress') and status='PUBLISHED' and title='Hello'")" 0) "published import"
R=$(req -X DELETE $API/admin/blog/$BID -H "$A"); check "26 DELETE /admin/blog/:id archives (soft delete)" $(ok "$(q "select status from \"BlogPost\" where id='$BID'")" ARCHIVED) "$(code "$R")"
R=$(req $API/blog/$BSLUG); check "27 archived post is gone from the public API" $(ok "$(code "$R")" 404) "$(code "$R")"

# ───────── sleeping ads ─────────
R=$(req "$API/ads/serving?placement=search"); check "28 serving with no matching ads → 200 []" $(ok "$(code "$R")$(body "$R" | tr -d ' \n')" "200[]") "$(code "$R") $(body "$R" | head -c 100)"
R=$(req -X POST $API/admin/sleeping-ads -H "$A" -H "$H" -d "{\"name\":\"T-MK ad $N\",\"headline\":\"Test headline\",\"ctaUrl\":\"/products\",\"placements\":[\"homepage\",\"pdp\"],\"priority\":10,\"weight\":100}")
AID=$(body "$R" | json id)
check "29 POST /admin/sleeping-ads → 201 SLEEPING BANNER 'Shop Now'" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | json status)" = SLEEPING ] && [ "$(body "$R" | json adType)" = BANNER ] && [ "$(body "$R" | json ctaText)" = "Shop Now" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req "$API/ads/serving?placement=homepage"); check "30 a SLEEPING ad is served for its placement with the public fields only" $(ok "$(body "$R" | python3 -c "
import sys,json;d=json.load(sys.stdin);a=[x for x in d if x['id']=='$AID'];print(len(a)==1 and 'impressions' not in a[0] and 'targetSegmentIds' not in a[0] and a[0]['headline']=='Test headline')")" True) "$(body "$R" | head -c 200)"
R=$(req "$API/ads/serving?placement=cart"); check "31 not served on a placement it doesn't target" $(ok "$(body "$R" | python3 -c "import sys,json;print(all(x['id']!='$AID' for x in json.load(sys.stdin)))")" True) "cart"
R=$(req "$API/ads/serving?placement=homepage&exclude=$AID"); check "32 exclude=<id> removes the ad (seen-ad rotation)" $(ok "$(body "$R" | python3 -c "import sys,json;print(all(x['id']!='$AID' for x in json.load(sys.stdin)))")" True) "exclude"
req -X PATCH $API/admin/sleeping-ads/$AID -H "$A" -H "$H" -d '{"targetCategoryIds":["cat-that-does-not-exist"]}' >/dev/null
R=$(req "$API/ads/serving?placement=homepage"); check "33 category-targeted ad is not served without a matching categoryIds" $(ok "$(body "$R" | python3 -c "import sys,json;print(all(x['id']!='$AID' for x in json.load(sys.stdin)))")" True) "targeting"
R=$(req "$API/ads/serving?placement=homepage&categoryIds=cat-that-does-not-exist"); check "34 …and is served when categoryIds matches" $(ok "$(body "$R" | python3 -c "import sys,json;print(any(x['id']=='$AID' for x in json.load(sys.stdin)))")" True) "targeting match"
req -X PATCH $API/admin/sleeping-ads/$AID -H "$A" -H "$H" -d '{"targetCategoryIds":[],"endDate":"2020-01-01T00:00:00.000Z"}' >/dev/null
R=$(req "$API/ads/serving?placement=homepage"); check "35 an ad whose endDate has passed is not served" $(ok "$(body "$R" | python3 -c "import sys,json;print(all(x['id']!='$AID' for x in json.load(sys.stdin)))")" True) "schedule"
req -X PATCH $API/admin/sleeping-ads/$AID -H "$A" -H "$H" -d '{"endDate":null}' >/dev/null
R=$(req -X PATCH $API/admin/sleeping-ads/$AID/status -H "$A" -H "$H" -d '{"status":"PAUSED"}'); check "36 PATCH /:id/status → PAUSED" $(ok "$(body "$R" | json status)" PAUSED) "$(code "$R")"
R=$(req "$API/ads/serving?placement=homepage"); check "37 PAUSED ads are not served" $(ok "$(body "$R" | python3 -c "import sys,json;print(all(x['id']!='$AID' for x in json.load(sys.stdin)))")" True) "paused"
req -X PATCH $API/admin/sleeping-ads/$AID/status -H "$A" -H "$H" -d '{"status":"ACTIVE"}' >/dev/null
R=$(req -X POST $API/ads/impression -H "$H" -d "{\"adId\":\"$AID\",\"placement\":\"homepage\"}"); check "38 POST /ads/impression → 200" $(ok "$(code "$R")" 200) "$(code "$R")"
R=$(req -X POST $API/ads/click -H "$H" -d "{\"adId\":\"$AID\",\"placement\":\"homepage\"}"); check "39 POST /ads/click → 200" $(ok "$(code "$R")" 200) "$(code "$R")"
R=$(req -X POST $API/ads/impression -H "$H" -d '{"adId":"does-not-exist"}'); check "40 impression for an unknown ad still → 200 (never errors)" $(ok "$(code "$R")" 200) "$(code "$R")"
check "41 counters bumped asynchronously" $(ok "$(waitq "select impressions*10+clicks from \"SleepingAd\" where id='$AID'" 11)" 11) "counters"
R=$(req $API/admin/sleeping-ads/$AID/stats -H "$A"); check "42 GET /:id/stats → impressions 1, clicks 1, ctr 100" $(ok "$(body "$R" | json impressions)$(body "$R" | json clicks)$(body "$R" | json ctr)" "11100") "$(body "$R" | head -c 200)"
R=$(req "$API/admin/sleeping-ads?status=ACTIVE&placement=homepage" -H "$A"); check "43 admin list filters + summary stats" $(ok "$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(any(x['id']=='$AID' for x in d['data']) and d['stats']['total']>=1 and d['stats']['active']>=1)")" True) "$(body "$R" | head -c 200)"

# ───────── reviews ─────────
R=$(req $API/products/$PID/reviews); check "44 GET /products/:id/reviews → {reviews, aggregate{averageRating,totalCount,distribution}}" $(ok "$(code "$R")$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(isinstance(d['reviews'],list) and set(d['aggregate'])>={'averageRating','totalCount','distribution'} and set(d['aggregate']['distribution'])=={'1','2','3','4','5'})")" "200True") "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/products/$PID/reviews -H "$H" -d '{"rating":5}'); check "45 submitting a review without a token → 401" $(ok "$(code "$R")" 401) "$(code "$R")"
reg() { req -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Rev\",\"lastName\":\"Tester\",\"email\":\"tmk-$1-$N@example.com\",\"phone\":\"$2\",\"password\":\"Test@123456\"}"; }
R=$(reg a "9877$(printf '%06d' $((N % 1000000)))")
CA=$(body "$R" | json accessToken); R=$(reg b "9878$(printf '%06d' $((N % 1000000)))"); CB=$(body "$R" | json accessToken)
check "46 fixture: two customers registered" $([ -n "$CA" ] && [ -n "$CB" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
R=$(req -X POST $API/products/$PID/reviews -H "$H" -H "Authorization: Bearer $CA" -d '{"rating":6}'); check "47 rating 6 → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/products/$PID/reviews -H "$H" -H "Authorization: Bearer $CA" -d '{"rating":4,"title":"Good","body":"Tastes great"}'); RA=$(body "$R" | json id)
check "48 customer without a purchase: review created PENDING, not verified (201)" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | json status)" = PENDING ] && [ "$(body "$R" | json isVerified)" = False ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
redis-cli --scan --pattern "rl:REVIEW_SUBMIT:*" | xargs -r redis-cli del >/dev/null
R=$(req -X POST $API/products/$PID/reviews -H "$H" -H "Authorization: Bearer $CA" -d '{"rating":5}'); check "49 second review by the same customer on the same product → 409" $(ok "$(code "$R")" 409) "$(code "$R")"
R=$(req $API/products/$PID/reviews); check "50 PENDING review is not public" $(ok "$(body "$R" | python3 -c "import sys,json;print(all(r['id']!='$RA' for r in json.load(sys.stdin)['reviews']))")" True) "pending visible"
# verified purchase: customer B orders (COD) and the order is confirmed
req -X POST $API/cart/items -H "$H" -H "Authorization: Bearer $CB" -d "{\"variantId\":\"$VID\",\"quantity\":1}" >/dev/null
R=$(req -X POST $API/orders -H "$H" -H "Authorization: Bearer $CB" -d "{\"shippingAddress\":$(ADDR 9876543210),\"paymentMethod\":\"COD\"}"); OB=$(body "$R" | json orderId); [ -z "$OB" ] && OB=$(body "$R" | json order.id)
[ -z "$OB" ] && OB=$(q "select id from \"Order\" where \"customerId\" in (select id from \"Customer\" where email='tmk-b-$N@example.com') limit 1")
req -X PATCH $API/admin/orders/$OB/status -H "$A" -H "$H" -d '{"status":"CONFIRMED","note":"marketing test"}' >/dev/null
R=$(req -X POST $API/products/$PID/reviews -H "$H" -H "Authorization: Bearer $CB" -d '{"rating":2,"title":"Meh"}'); RB=$(body "$R" | json id)
check "51 customer with a confirmed order for the product → isVerified true + orderId" $(ok "$(code "$R")$(body "$R" | json isVerified)$(q "select (\"orderId\"='$OB')::text from \"ProductReview\" where id='$RB'")" "201Truetrue") "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X PATCH $API/admin/reviews/$RA/approve -H "$A"); check "52 admin approve → APPROVED with publishedAt" $([ "$(body "$R" | json status)" = APPROVED ] && [ -n "$(body "$R" | json publishedAt)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
req -X PATCH $API/admin/reviews/$RB/approve -H "$A" >/dev/null
check "53 product.reviewCount=2, averageRating=3 recalculated from approved reviews" $(ok "$(q "select \"reviewCount\"||'/'||\"averageRating\" from \"Product\" where id='$PID'")" "2/3") "$(q "select \"reviewCount\"||'/'||\"averageRating\" from \"Product\" where id='$PID'")"
R=$(req "$API/products/$PID/reviews?sort=rating_low"); check "54 public list returns both approved reviews, sorted lowest first, with first-name + initial" $(ok "$(body "$R" | python3 -c "
import sys,json;d=json.load(sys.stdin);r=d['reviews'];print(len(r)==2 and r[0]['rating']==2 and r[0]['isVerified'] is True and r[0]['reviewerName']=='Rev T.' and d['aggregate']['totalCount']==2 and d['aggregate']['distribution']['4']==1)")" True) "$(body "$R" | head -c 300)"
R=$(req -X POST $API/reviews/$RA/helpful -H "Authorization: Bearer $CB"); check "55 POST /reviews/:id/helpful increments helpfulCount" $(ok "$(code "$R")$(body "$R" | json helpfulCount)" "2001") "$(code "$R") $(body "$R" | head -c 100)"
R=$(req -X POST $API/reviews/$RA/helpful); check "56 helpful without a token → 401" $(ok "$(code "$R")" 401) "$(code "$R")"
R=$(req -X PATCH $API/admin/reviews/$RA/reply -H "$A" -H "$H" -d '{"adminReply":"Thanks for the feedback!"}'); check "57 admin reply saved" $(ok "$(body "$R" | json adminReply)" "Thanks for the feedback!") "$(code "$R")"
R=$(req "$API/products/$PID/reviews"); check "57b …and shown publicly on the approved review" $(ok "$(body "$R" | python3 -c "import sys,json;print(any(r['adminReply']=='Thanks for the feedback!' for r in json.load(sys.stdin)['reviews']))")" True) "reply hidden"
R=$(req "$API/admin/reviews?status=APPROVED&productId=$PID&rating=4" -H "$A"); check "58 admin list filters by status/product/rating and includes customer + product" $(ok "$(body "$R" | python3 -c "
import sys,json;d=json.load(sys.stdin);r=d['data'];print(len(r)==1 and r[0]['customer']['firstName']=='Rev' and r[0]['product']['name'] and 'pendingCount' in d)")" True) "$(body "$R" | head -c 300)"
R=$(req -X PATCH $API/admin/reviews/$RB/reject -H "$A"); check "59 reject → REJECTED and rating recalculated (1 review, 4.0)" $(ok "$(body "$R" | json status)$(q "select \"reviewCount\"||'/'||\"averageRating\" from \"Product\" where id='$PID'")" "REJECTED1/4") "$(code "$R")"
R=$(req -X DELETE $API/admin/reviews/$RA -H "$A"); check "60 DELETE review → count back to 0, averageRating null" $(ok "$(code "$R")$(q "select \"reviewCount\"||'/'||coalesce(\"averageRating\"::text,'null') from \"Product\" where id='$PID'")" "2000/null") "$(code "$R")"

# ───────── UTM on orders ─────────
newcart() { G=$(python3 -c 'import uuid;print(uuid.uuid4())'); req -X POST $API/cart/items -H "$H" -H "X-Guest-Token: $G" -d "{\"variantId\":\"$VID\",\"quantity\":1}" >/dev/null; }
newcart; R=$(req -X POST $API/orders -H "$H" -H "X-Guest-Token: $G" -d "{\"guestEmail\":\"tmk-utm-$N@example.com\",\"shippingAddress\":$(ADDR 9876500101),\"paymentMethod\":\"COD\",\"utm\":{\"source\":\"pinterest\",\"medium\":\"cpc\",\"campaign\":\"spring_sale\",\"content\":\"pin_a\",\"term\":\"whey\"}}")
UO=$(body "$R" | json orderId); [ -z "$UO" ] && UO=$(q "select id from \"Order\" where \"guestEmail\"='tmk-utm-$N@example.com'")
check "61 POST /orders accepts utm{} and stores utm* on the order" $([ "$(code "$R")" = 201 ] && [ "$(q "select \"utmSource\"||'|'||\"utmMedium\"||'|'||\"utmCampaign\"||'|'||\"utmContent\"||'|'||\"utmTerm\" from \"Order\" where id='$UO'")" = "pinterest|cpc|spring_sale|pin_a|whey" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req $API/admin/orders/$UO -H "$A"); check "62 admin order detail exposes utm fields" $(ok "$(body "$R" | json utmSource)$(body "$R" | json utmCampaign)" "pinterestspring_sale") "$(body "$R" | head -c 200)"
newcart; R=$(req -X POST $API/orders -H "$H" -H "X-Guest-Token: $G" -d "{\"guestEmail\":\"tmk-nutm-$N@example.com\",\"shippingAddress\":$(ADDR 9876500102),\"paymentMethod\":\"COD\"}")
check "63 an order without utm params keeps utm* NULL (nothing inferred)" $(ok "$(q "select \"utmSource\" is null and \"utmMedium\" is null from \"Order\" where \"guestEmail\"='tmk-nutm-$N@example.com'")" t) "$(code "$R")"
R=$(req $API/admin/analytics/utm-sources -H "$A"); check "64 GET /admin/analytics/utm-sources: top sources, campaigns, organic vs paid" $(ok "$(body "$R" | python3 -c "
import sys,json;d=json.load(sys.stdin)
s=[x for x in d['topSources'] if x['source']=='pinterest'];c=[x for x in d['topCampaigns'] if x['campaign']=='spring_sale']
print(len(s)==1 and len(c)==1 and d['organicVsPaid']['paid']['orders']>=1 and 'organic' in d['organicVsPaid'])")" True) "$(body "$R" | head -c 300)"

# ───────── storefront + admin pages ─────────
R=$(req $SF/blog); check "65 storefront /blog renders (200, 'Blog & Guides')" $(ok "$(code "$R")$(body "$R" | grep -c 'Blog &amp; Guides')" "2001") "$(code "$R")"
check "66 /blog is titled 'Blog | NutroPact'" $(ok "$(body "$R" | grep -o '<title>[^<]*</title>')" "<title>Blog | NutroPact</title>") "$(body "$R" | grep -o '<title>[^<]*</title>')"
R=$(req $SF/products/$SLUG); PDP=$(body "$R"); check "67 PDP renders the reviews section ('Customer Reviews' + a write-a-review CTA), .product-title and Speakable JSON-LD" $([ "$(code "$R")" = 200 ] && grep -q 'Customer Reviews' <<<"$PDP" && grep -q 'product-title' <<<"$PDP" && grep -q 'SpeakableSpecification' <<<"$PDP" && grep -qi 'write a review' <<<"$PDP" && echo 0 || echo 1) "$(code "$R")"
R=$(req $AD/integrations/pinterest); check "68 admin /integrations/pinterest loads (200, or 307 → /login for the auth gate)" $([ "$(code "$R")" = 200 ] || [ "$(code "$R")" = 307 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req $AD/reviews); check "69 admin /reviews loads (200, or 307 → /login for the auth gate)" $([ "$(code "$R")" = 200 ] || [ "$(code "$R")" = 307 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req $AD/blog); check "70 admin /blog loads (200, or 307 → /login for the auth gate)" $([ "$(code "$R")" = 200 ] || [ "$(code "$R")" = 307 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req $AD/sleeping-ads); check "71 admin /sleeping-ads loads (200, or 307 → /login for the auth gate)" $([ "$(code "$R")" = 200 ] || [ "$(code "$R")" = 307 ] && echo 0 || echo 1) "$(code "$R")"
cat > $SCR/pw.js <<JS
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const out = {};
  await p.goto('$SF/?utm_source=test&utm_medium=email', { waitUntil: 'domcontentloaded' });
  try { await p.waitForFunction(() => sessionStorage.getItem('np_utm'), null, { timeout: 8000 }); } catch {}
  out.utm = await p.evaluate(() => sessionStorage.getItem('np_utm'));
  try { await p.waitForSelector('[data-ad-slot="homepage"]', { timeout: 15000 }); out.slot = true; } catch { out.slot = false; }
  out.seen = await p.evaluate(() => sessionStorage.getItem('np_seen_ads'));
  await p.goto('$SF/products', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(500);
  out.utm2 = await p.evaluate(() => sessionStorage.getItem('np_utm'));
  await b.close(); console.log(JSON.stringify(out));
})().catch((e) => { console.log(JSON.stringify({ error: String(e) })); });
JS
PWR=$(cd $SCR && NODE_PATH=$(npm root -g 2>/dev/null):/usr/lib/node_modules timeout 90 node pw.js 2>&1 | tail -1)
check "72 visiting /?utm_source=test sets sessionStorage np_utm {source,medium,capturedAt}" $(echo "$PWR" | py "
import sys,json;d=json.loads(sys.stdin.read());u=json.loads(d['utm']);assert u['source']=='test' and u['medium']=='email' and u['capturedAt']") "$PWR"
check "73 homepage renders an AdSlot in the DOM for an active homepage ad, and records it in np_seen_ads" $(echo "$PWR" | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['slot'] is True and '$AID' in d['seen']") "$PWR"
check "74 UTM params survive client navigation (not overwritten without new params)" $(echo "$PWR" | py "
import sys,json;d=json.loads(sys.stdin.read());assert json.loads(d['utm2'])['source']=='test'") "$PWR"

echo; echo "Passed: $PASS  Failed: $FAIL"
[ "$FAIL" = 0 ]
