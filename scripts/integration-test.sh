#!/usr/bin/env bash
# Phase 1 API integration test (Step 6). Requires the API on :3001 against a seeded database.
# Usage: scripts/integration-test.sh   (exit code = number of failed checks)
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
check() { # name, condition(0=ok), detail
  if [ "$2" = 0 ]; then PASS=$((PASS+1)); echo "PASS  $1"; else FAIL=$((FAIL+1)); echo "FAIL  $1 :: $3"; fi; }
req() { curl -s -w '\n%{http_code}' "$@"; }
body() { sed '$d' <<<"$1"; }
code() { tail -n1 <<<"$1"; }
H='Content-Type: application/json'

R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}')
ADMIN_TOKEN=$(body "$R" | json accessToken); ROLE=$(body "$R" | json user.role); RT=$(body "$R" | json refreshToken)
check "1 admin login (token, role SUPER_ADMIN)" $([ -n "$ADMIN_TOKEN" ] && [ "$ROLE" = SUPER_ADMIN ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
check "1b admin login returns refreshToken" $([ -n "$RT" ] && echo 0 || echo 1) "no refreshToken in response"
A="Authorization: Bearer $ADMIN_TOKEN"

R=$(req $API/admin/auth/me -H "$A"); check "2 admin me" $([ "$(body "$R" | json role)" = SUPER_ADMIN ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"

EMAIL="it-$(date +%s)@example.com"
R=$(req -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Test\",\"lastName\":\"User\",\"email\":\"$EMAIL\",\"phone\":\"9$(date +%s | tail -c 10)\",\"password\":\"Test@123456\",\"marketingConsent\":true,\"whatsappConsent\":false}")
CUSTOMER_TOKEN=$(body "$R" | json accessToken); CRT=$(body "$R" | json refreshToken)
check "3 customer register" $([ -n "$CUSTOMER_TOKEN" ] && [ "$(body "$R" | json user.email)" = "$EMAIL" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
check "3b register returns refreshToken" $([ -n "$CRT" ] && echo 0 || echo 1) "no refreshToken in response"
C="Authorization: Bearer $CUSTOMER_TOKEN"

R=$(req -X POST $API/auth/login -H "$H" -d "{\"email\":\"$EMAIL\",\"password\":\"Test@123456\"}"); check "4 customer login" $([ -n "$(body "$R" | json accessToken)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"

R=$(req "$API/products?limit=5"); N=$(body "$R" | json total); check "5 list products (total>=4)" $([ "${N:-0}" -ge 4 ] && echo 0 || echo 1) "$(code "$R") total=$N"
R=$(req $API/products/nutropact-whey-protein-gold); VARIANT_ID=$(body "$R" | json variants.0.id)
check "6 product by slug (variants + images array)" $([ -n "$VARIANT_ID" ] && body "$R" | python3 -c "import sys,json;assert isinstance(json.load(sys.stdin)['images'],list)" 2>/dev/null && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req "$API/products/search?q=whey"); check "7 search" $([ "$(body "$R" | json total)" -ge 1 ] 2>/dev/null && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"

SLUG="test-product-$(date +%s)"
R=$(req -X POST $API/admin/products -H "$A" -H "$H" -d "{\"name\":\"Test Product\",\"slug\":\"$SLUG\",\"description\":\"A test product\",\"isActive\":true,\"isFeatured\":false,\"categoryIds\":[],\"variants\":[{\"name\":\"Default\",\"sku\":\"TEST-$(date +%s)\",\"price\":999,\"isActive\":true}]}")
check "8 create product" $([ -n "$(body "$R" | json id)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"

GT="$(python3 -c 'import uuid;print(uuid.uuid4())')"
R=$(req -X POST $API/cart/items -H "$H" -H "X-Guest-Token: $GT" -d "{\"variantId\":\"$VARIANT_ID\",\"quantity\":2}")
check "9 guest cart add item" $([ "$(body "$R" | json itemCount)" = 2 ] && [ "$(body "$R" | json subtotal)" != 0 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req $API/cart -H "X-Guest-Token: $GT"); TOTAL=$(body "$R" | json total); check "10 get cart" $([ -n "$(body "$R" | json items.0.id)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/cart/apply-coupon -H "$H" -H "X-Guest-Token: $GT" -d '{"code":"WELCOME10"}'); T2=$(body "$R" | json total)
check "11 apply coupon" $([ -n "$(body "$R" | json appliedCoupon.code)" ] && python3 -c "import sys;sys.exit(0 if float('$T2')<float('$TOTAL') else 1)" && echo 0 || echo 1) "$(code "$R") total $TOTAL -> $T2 $(body "$R" | head -c 300)"
R=$(req -X DELETE $API/cart/coupon -H "X-Guest-Token: $GT"); check "12 remove coupon" $([ -z "$(body "$R" | json appliedCoupon.code)" ] && [ "$(body "$R" | json total)" = "$TOTAL" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"

R=$(req -X POST $API/cart/items -H "$H" -H "$C" -d "{\"variantId\":\"$VARIANT_ID\",\"quantity\":1}"); CART_ID=$(body "$R" | json id)
check "12b customer cart add" $([ -n "$CART_ID" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
ADDR='{"firstName":"Test","lastName":"User","addressLine1":"123 MG Road","city":"Mumbai","state":"Maharashtra","pincode":"400001","country":"IN","phone":"9876543210"}'
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"billingAddress\":$ADDR}")
ORDER_NUMBER=$(body "$R" | json orderNumber); ORDER_ID=$(body "$R" | json orderId)
check "13 create order (NP-YYYYMMDD-XXXXX)" $(echo "$ORDER_NUMBER" | grep -Eq '^NP-[0-9]{8}-[0-9]{5}' && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req $API/orders/$ORDER_NUMBER -H "$C"); check "14 get order (PENDING, items, address)" $([ "$(body "$R" | json status)" = PENDING ] && [ -n "$(body "$R" | json items.0.name)" ] && [ -n "$(body "$R" | json shippingAddress.city)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req -X POST $API/payments/create-order -H "$C" -H "$H" -d "{\"orderId\":\"$ORDER_ID\"}")
check "15 razorpay create-order -> 503 'Payment not configured — contact support'" $([ "$(code "$R")" = 503 ] && body "$R" | grep -qi "Payment not configured" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"

R=$(req "$API/admin/inventory?limit=100" -H "$A"); RES=$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(sum(r['reservedQuantity'] for r in d['data'] if r['variant']['id']=='$VARIANT_ID'))" 2>/dev/null)
check "16 inventory reserved increased (>=1)" $([ "${RES:-0}" -ge 1 ] && echo 0 || echo 1) "$(code "$R") reserved=$RES"
R=$(req $API/admin/orders -H "$A"); check "17 admin list orders contains order" $([ -n "$ORDER_NUMBER" ] && body "$R" | grep -q "$ORDER_NUMBER" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X PATCH $API/admin/orders/$ORDER_ID/status -H "$A" -H "$H" -d '{"status":"CONFIRMED","note":"Confirmed by integration test"}')
check "18 update order status -> CONFIRMED" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"

R=$(req $API/cms/homepage); NB=$(body "$R" | python3 -c "import sys,json;print(len(json.load(sys.stdin)['banners']))" 2>/dev/null); check "19 cms homepage (2 banners)" $([ "$NB" = 2 ] && echo 0 || echo 1) "$(code "$R") banners=$NB"
R=$(req $API/cms/menus/header); check "20 header menu items" $([ -n "$(body "$R" | json items.0.label)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"

R=$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/analytics/events -H "$H" -d '{"anonymousId":"anon-test-001","sessionId":"session-test-001","eventType":"PAGE_VIEW","pageUrl":"/","consentGiven":true}')
check "21 analytics ingest -> 202" $([ "$R" = 202 ] && echo 0 || echo 1) "got $R"
sleep 2
if [ -n "$DATABASE_URL" ]; then N=$(psql "$DATABASE_URL" -tAc "select count(*) from \"VisitorEvent\" where \"anonymousId\"='anon-test-001'"); check "21b event persisted" $([ "${N:-0}" -ge 1 ] && echo 0 || echo 1) "rows=$N"; fi

for i in $(seq 1 100); do curl -s -o /dev/null -X POST $API/analytics/events -H "$H" -d "{\"anonymousId\":\"anon-$i\",\"sessionId\":\"s-$i\",\"eventType\":\"PAGE_VIEW\",\"pageUrl\":\"/\",\"consentGiven\":true}" & done
T=$(curl -s -o /dev/null -w '%{time_total}' "$API/products?limit=1"); wait
check "22 products during analytics burst < 0.5s" $(python3 -c "print(0 if $T<0.5 else 1)") "took ${T}s"

R=$(req $API/admin/settings -H "$A"); check "23 get settings" $([ "$(code "$R")" = 200 ] && body "$R" | grep -q 'store.name' && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req -X PATCH $API/admin/settings -H "$A" -H "$H" -d '{"store.name":"NutroPact","shipping.free_above":"999"}'); check "24 update settings" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"


# ── Promotions (flash sale → BOGO → bundle → auto-discount, each created via the admin API) ──
near() { python3 -c "import sys;sys.exit(0 if abs(float('${1:-x}')-float('${2:-y}'))<0.011 else 1)" 2>/dev/null && echo 0 || echo 1; }
iso() { python3 -c "import datetime,sys;print((datetime.datetime.utcnow()+datetime.timedelta(hours=float(sys.argv[1]))).strftime('%Y-%m-%dT%H:%M:%SZ'))" "$1"; }
R=$(req $API/products/nutropact-whey-protein-gold); PROMO_PID=$(body "$R" | json id); PROMO_VID=$(body "$R" | json variants.0.id); PRICE=$(body "$R" | json variants.0.price)
TAG="itest-$(date +%s)"
newcart() { python3 -c 'import uuid;print(uuid.uuid4())'; }
cartq() { req -X POST $API/cart/items -H "$H" -H "X-Guest-Token: $1" -d "{\"variantId\":\"$PROMO_VID\",\"quantity\":$2}"; }

# flash sale: 50% off the product
R=$(req -X POST $API/admin/promotions/flash-sales -H "$A" -H "$H" -d "{\"name\":\"$TAG flash\",\"discountType\":\"PERCENTAGE\",\"discountValue\":50,\"startsAt\":\"$(iso -1)\",\"endsAt\":\"$(iso 1)\",\"productIds\":[\"$PROMO_PID\"]}")
FS_ID=$(body "$R" | json id); check "25 create flash sale (admin)" $([ -n "$FS_ID" ] && [ "$(body "$R" | json status)" = active ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req $API/promotions/active-flash-sales); check "25b flash sale in public endpoint" $(body "$R" | grep -q "$FS_ID" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
G1=$(newcart); R=$(cartq $G1 1)
check "25c cart total reflects flash sale (50% off, subtotal stays MRP)" $([ "$(near "$(body "$R" | json total)" "$(python3 -c "print($PRICE*0.5)")")" = 0 ] && [ "$(near "$(body "$R" | json subtotal)" "$PRICE")" = 0 ] && [ -n "$(body "$R" | json items.0.flashSale.id)" ] && echo 0 || echo 1) "$(body "$R" | head -c 400)"
R=$(req -X DELETE $API/admin/promotions/flash-sales/$FS_ID -H "$A"); R2=$(req $API/promotions/active-flash-sales)
check "25d flash sale soft-delete removes it from public endpoint" $([ "$(code "$R")" = 200 ] && ! body "$R2" | grep -q "$FS_ID" && echo 0 || echo 1) "$(code "$R") $(body "$R2" | head -c 200)"

# BOGO: buy 2 get 1 free
R=$(req -X POST $API/admin/promotions/bogo -H "$A" -H "$H" -d "{\"name\":\"$TAG bogo\",\"buyProductIds\":[\"$PROMO_PID\"],\"buyQuantity\":2,\"getQuantity\":1,\"getDiscountType\":\"PERCENTAGE\",\"getDiscountValue\":100}")
BOGO_ID=$(body "$R" | json id); check "26 create BOGO (admin)" $([ -n "$BOGO_ID" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req $API/promotions/active-bogo); check "26b BOGO in public endpoint" $(body "$R" | grep -q "$BOGO_ID" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
G2=$(newcart); R=$(cartq $G2 3)
check "26c cart total reflects BOGO (3 units, 1 free)" $([ "$(near "$(body "$R" | json total)" "$(python3 -c "print($PRICE*2)")")" = 0 ] && echo 0 || echo 1) "$(body "$R" | head -c 400)"
req -X DELETE $API/admin/promotions/bogo/$BOGO_ID -H "$A" >/dev/null

# bundle: 2 × variant at 1.5 × price
BP=$(python3 -c "print(round($PRICE*1.5,2))")
R=$(req -X POST $API/admin/promotions/bundles -H "$A" -H "$H" -d "{\"name\":\"$TAG bundle\",\"slug\":\"$TAG-bundle\",\"bundlePrice\":$BP,\"items\":[{\"variantId\":\"$PROMO_VID\",\"quantity\":2}]}")
BUN_ID=$(body "$R" | json id); check "27 create bundle (admin)" $([ -n "$BUN_ID" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req $API/promotions/bundles); check "27b bundle in public list" $(body "$R" | grep -q "$BUN_ID" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req $API/promotions/bundles/$TAG-bundle); check "27c bundle by slug (savings computed)" $([ "$(near "$(body "$R" | json savings)" "$(python3 -c "print($PRICE*2-$BP)")")" = 0 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
G3=$(newcart); R=$(req -X POST $API/cart/bundles -H "$H" -H "X-Guest-Token: $G3" -d "{\"bundleId\":\"$BUN_ID\",\"quantity\":1}")
check "27d cart total = bundle price" $([ "$(near "$(body "$R" | json total)" "$BP")" = 0 ] && [ "$(body "$R" | json bundles.0.slug)" = "$TAG-bundle" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 400)"
R=$(req -X POST $API/orders -H "$H" -H "X-Guest-Token: $G3" -d "{\"guestEmail\":\"promo-$TAG@example.com\",\"shippingAddress\":$ADDR}")
PO_ID=$(body "$R" | json orderId); R=$(req $API/admin/orders/$PO_ID -H "$A")
check "27e bundle order stores original prices + discount" $([ "$(near "$(body "$R" | json discountAmount)" "$(python3 -c "print($PRICE*2-$BP)")")" = 0 ] && [ "$(near "$(body "$R" | json items.0.price)" "$PRICE")" = 0 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 500)"
[ -n "$PO_ID" ] && req -X PATCH $API/admin/orders/$PO_ID/status -H "$A" -H "$H" -d '{"status":"CANCELLED","note":"integration test cleanup"}' >/dev/null
req -X DELETE $API/admin/promotions/bundles/$BUN_ID -H "$A" >/dev/null

# auto-discount: 10% off any cart (exclusive, top priority)
R=$(req -X POST $API/admin/promotions/auto-discounts -H "$A" -H "$H" -d "{\"name\":\"$TAG auto\",\"priority\":900,\"stackingMode\":\"EXCLUSIVE\",\"conditions\":[{\"type\":\"MIN_ITEM_COUNT\",\"value\":1}],\"discountType\":\"PERCENTAGE\",\"discountValue\":10}")
AUTO_ID=$(body "$R" | json id); check "28 create auto-discount (admin)" $([ -n "$AUTO_ID" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req "$API/admin/promotions/auto-discounts?status=active" -H "$A"); check "28b list filters by status" $(body "$R" | grep -q "$AUTO_ID" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
G4=$(newcart); R=$(cartq $G4 1)
check "28c cart total reflects auto-discount (10% off)" $([ "$(near "$(body "$R" | json total)" "$(python3 -c "print($PRICE*0.9)")")" = 0 ] && echo 0 || echo 1) "$(body "$R" | head -c 400)"
R=$(req -X POST $API/cart/apply-coupon -H "$H" -H "X-Guest-Token: $G4" -d '{"code":"WELCOME10"}')
check "28d coupon applies on the post-promotion subtotal" $([ "$(body "$R" | json appliedCoupon.code)" = WELCOME10 ] && python3 -c "import sys;sys.exit(0 if float('$(body "$R" | json total)')<float('$PRICE')*0.9 else 1)" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 400)"
req -X DELETE $API/admin/promotions/auto-discounts/$AUTO_ID -H "$A" >/dev/null
R=$(req $API/cart -H "X-Guest-Token: $G4"); check "28e deleted auto-discount no longer applies" $([ "$(near "$(body "$R" | json promotions.autoDiscount)" 0)" = 0 ] && echo 0 || echo 1) "$(body "$R" | head -c 300)"

echo "---- $PASS passed, $FAIL failed"; exit $FAIL
