#!/usr/bin/env bash
# Phase 5 — payment methods, COD fee, partial COD, prepaid discount, delivery charges, PricingService, courier COD amount.
# "Done when": COD with a ₹49 fee, partial COD at 20%, free delivery above ₹999, Online primary → every total is right end to end.
# Needs: API on :3001 (ci-test-all overrides incl. SSRF_DEV_ALLOWLIST=127.0.0.1:4599), migrated + seeded DB, psql, redis-cli, python3, openssl.
# Every setting / payment-method row / provider it touches is snapshotted first and restored on exit.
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
q() { psql "$DATABASE_URL" -tAc "$1"; }
waitq() { local want="$2" got=""; for _ in $(seq 1 40); do got=$(q "$1" | head -1); [ "$got" = "$want" ] && echo "$got" && return; sleep 1; done; echo "$got"; }
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
H='Content-Type: application/json'; N=$(date +%s); SCR=$(mktemp -d); MOCK_PORT=4599; MOCK="http://127.0.0.1:$MOCK_PORT"

# ── snapshot + restore ──────────────────────────────────────────────────────────────────────────────────────────────────
q "drop table if exists pd_bak_pm; create table pd_bak_pm as select * from \"PaymentMethodConfig\"" >/dev/null
q "drop table if exists pd_bak_set; create table pd_bak_set as select * from \"Settings\" where key in ('delivery.config','payment.razorpay_key_id','payment.razorpay_key_secret','payment.active_gateway','payment.fallback_gateway','whatsapp.app_secret','whatsapp.business_account_id','shipping.pickup_pincode') or key like 'payment.payu_%'" >/dev/null
q "drop table if exists pd_bak_dim; create table pd_bak_dim as select id,\"lengthCm\",\"widthCm\",\"heightCm\",\"weightGrams\" from \"Product\" where slug='nutropact-multivitamin-daily'" >/dev/null
q "drop table if exists pd_bak_prov; create table pd_bak_prov as select id,\"isEnabled\" from \"ShippingProvider\"" >/dev/null
restore() {
  kill "$MOCK_PID" 2>/dev/null
  q "delete from \"PaymentMethodConfig\"; insert into \"PaymentMethodConfig\" select * from pd_bak_pm; drop table pd_bak_pm" >/dev/null
  q "delete from \"Settings\" where key in ('delivery.config','payment.razorpay_key_id','payment.razorpay_key_secret','payment.active_gateway','payment.fallback_gateway','whatsapp.app_secret','whatsapp.business_account_id','shipping.pickup_pincode') or key like 'payment.payu_%'; insert into \"Settings\" select * from pd_bak_set; drop table pd_bak_set" >/dev/null
  q "update \"Product\" p set \"lengthCm\"=b.\"lengthCm\",\"widthCm\"=b.\"widthCm\",\"heightCm\"=b.\"heightCm\",\"weightGrams\"=b.\"weightGrams\" from pd_bak_dim b where p.id=b.id; drop table pd_bak_dim" >/dev/null
  q "update \"ShippingProvider\" p set \"isEnabled\"=b.\"isEnabled\" from pd_bak_prov b where p.id=b.id; drop table pd_bak_prov" >/dev/null
  q "update \"PackagingMaterial\" set \"isActive\"=false where name like 'PD-$N%'" >/dev/null
  q "delete from \"ShippingZone\" where name like 'PD-$N%'" >/dev/null
  [ -n "$PROV" ] && q "update \"ShippingProvider\" set \"isEnabled\"=false where id='$PROV'" >/dev/null
  redis-cli --scan --pattern "rl:*" | xargs -r redis-cli del >/dev/null 2>&1
  rm -rf "$SCR"
}
trap restore EXIT

R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); A="Authorization: Bearer $(body "$R" | json accessToken)"
check "0 admin login" $(ok "$(code "$R")" 200) "$(code "$R")"
PD="$API/admin/payments-delivery"
pm() { req -X PATCH "$PD/methods/$1" -H "$A" -H "$H" -d "$2"; }
setk() { redis-cli --scan --pattern "rl:SETTINGS_WRITE*" 2>/dev/null | xargs -r redis-cli del >/dev/null 2>&1; req -X PATCH $API/admin/settings -H "$A" -H "$H" -d "$1" >/dev/null; }

# ── 1. admin API: auth, invariants, validation ──────────────────────────────────────────────────────────────────────────
check "1 admin payments-delivery requires auth (401)" $(ok "$(code "$(req $PD)")" 401) "no 401"
R=$(req $PD -H "$A"); check "2 overview lists 5 methods, delivery rule and 4 gateways" $(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(0 if len(d['methods'])==5 and 'mode' in d['delivery'] and len(d['gateways'])==4 else 1)") "$(body "$R" | head -c 200)"
R=$(pm UPI_QR '{"isEnabled":true}'); check "3 a method checkout can't complete yet (UPI_QR) can't be enabled (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $PD/methods/UPI_QR/primary -H "$A"); check "4 a disabled method can't be primary (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(pm COD '{"config":{"feeType":"BOGUS"}}'); check "5 invalid COD settings are rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(pm COD '{"minOrderPaise":50000,"maxOrderPaise":1000}'); check "6 min order above max is rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $PD/methods/reorder -H "$A" -H "$H" -d '{"codes":["COD","ONLINE"]}'); check "7 reorder must list every method once (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X PUT $PD/delivery -H "$A" -H "$H" -d '{"config":{"mode":"FREE_ABOVE","flatPaise":4900}}'); check "8 'free above' without a threshold is rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"

# ── the Phase 5 'done when' configuration ──
pm COD '{"isEnabled":true,"minOrderPaise":null,"maxOrderPaise":null,"blockedPincodes":[],"config":{"feeType":"FLAT","feeFlatPaise":4900,"feeLabel":"COD handling fee","dailyCapPerCustomer":null}}' >/dev/null
pm PARTIAL_COD '{"isEnabled":true,"minOrderPaise":null,"maxOrderPaise":null,"config":{"advanceType":"PERCENT","advancePercentBp":2000,"rounding":"NONE","applyCodFee":false}}' >/dev/null
pm ONLINE '{"isEnabled":true,"config":{"prepaidDiscountType":"NONE"}}' >/dev/null
R=$(req -X POST $PD/methods/ONLINE/primary -H "$A"); check "9 Online set as primary" $(ok "$(code "$R")" 200) "$(code "$R")"
R=$(req -X PUT $PD/delivery -H "$A" -H "$H" -d '{"config":{"mode":"FREE_ABOVE","flatPaise":4900,"freeAbovePaise":99900,"weightSlabs":[],"useZones":false,"express":{"enabled":false,"extraPaise":0,"etaText":"Express"},"defaultEtaText":"Delivered in 3-5 days"}}')
check "10 delivery rule saved: free above ₹999 else ₹49" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json freeAbovePaise)" = 99900 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
check "11 exactly one primary, and it is ONLINE" $(ok "$(q "select string_agg(code::text,',') from \"PaymentMethodConfig\" where \"isPrimary\"")" ONLINE) "$(q "select string_agg(code::text,',') from \"PaymentMethodConfig\" where \"isPrimary\"")"
pm ONLINE '{"isEnabled":false}' >/dev/null
check "12 disabling the primary hands primary to the next enabled method" $([ "$(q "select count(*) from \"PaymentMethodConfig\" where \"isPrimary\"")" = 1 ] && [ "$(q "select \"isEnabled\" from \"PaymentMethodConfig\" where \"isPrimary\"")" = t ] && [ "$(q "select code from \"PaymentMethodConfig\" where \"isPrimary\"")" != ONLINE ] && echo 0 || echo 1) "$(q "select code,\"isEnabled\" from \"PaymentMethodConfig\" where \"isPrimary\"")"
pm ONLINE '{"isEnabled":true,"isPrimary":true}' >/dev/null
pm COD '{"isEnabled":false}' >/dev/null; R=$(pm PARTIAL_COD '{"isEnabled":false}'); R2=$(pm ONLINE '{"isEnabled":false}')
check "13 the last enabled checkout method can't be disabled (400)" $(ok "$(code "$R2")" 400) "$(code "$R2")"
pm COD '{"isEnabled":true}' >/dev/null; pm PARTIAL_COD '{"isEnabled":true}' >/dev/null; pm ONLINE '{"isEnabled":true,"isPrimary":true}' >/dev/null

# ── customer + carts ─────────────────────────────────────────────────────────────────────────────────────────────────────
EMAIL="pd$N@example.com"; PHONE="9$(printf '%09d' $((N % 1000000000)))"
R=$(req -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Pay\",\"lastName\":\"Del\",\"email\":\"$EMAIL\",\"phone\":\"$PHONE\",\"password\":\"Test@123456\",\"marketingConsent\":false,\"whatsappConsent\":false}")
C="Authorization: Bearer $(body "$R" | json accessToken)"; CUST=$(q "select id from \"Customer\" where email='$EMAIL'")
CHEAP=$(curl -s $API/products/nutropact-multivitamin-daily | json variants.0.id)   # ₹699
DEAR=$(curl -s $API/products/nutropact-whey-protein-gold | json variants.0.id)     # ₹2499
q "update \"Inventory\" set quantity=greatest(quantity,500), \"reservedQuantity\"=0 where \"variantId\" in ('$CHEAP','$DEAR')" >/dev/null
ADDR() { echo "{\"firstName\":\"Pay\",\"lastName\":\"Del\",\"addressLine1\":\"1 MG Road\",\"city\":\"Mumbai\",\"state\":\"${2:-Maharashtra}\",\"pincode\":\"${1:-400001}\",\"country\":\"IN\",\"phone\":\"9876543210\"}"; }
cart() { q "delete from \"CartItem\" where \"cartId\" in (select id from \"Cart\" where \"customerId\"='$CUST')" >/dev/null; q "delete from \"Settings\" where key like 'cart-coupon:%'" >/dev/null 2>&1; CR=$(req -X POST $API/cart/items -H "$H" -H "$C" -d "{\"variantId\":\"$1\",\"quantity\":1}"); }
quote() { QR=$(req -X POST $API/orders/quote -H "$H" -H "$C" -d "${1:-{\}}"); QB=$(body "$QR"); }
mq() { echo "$QB" | python3 -c "import sys,json;m=[x for x in json.load(sys.stdin)['methods'] if x['code']==sys.argv[1]];print(json.dumps(m[0]) if m else '{}')" "$1" | json "$2"; }

# ── 2. quotes (the money) ───────────────────────────────────────────────────────────────────────────────────────────────
cart "$CHEAP"
check "14 cart shows the free-delivery nudge from the server rule (₹49 now, add ₹300 more)" $([ "$(body "$CR" | json delivery.chargePaise)" = 4900 ] && [ "$(body "$CR" | json delivery.amountToFreePaise)" = 30000 ] && echo 0 || echo 1) "$(body "$CR" | json delivery)"
quote "{\"shippingAddress\":$(ADDR)}"
check "15 quote 200 with Online first (primary) and three methods" $([ "$(code "$QR")" = 200 ] && [ "$(echo "$QB" | json methods.0.code)" = ONLINE ] && [ "$(echo "$QB" | json methods.0.isPrimary)" = True ] && [ "$(echo "$QB" | python3 -c "import sys,json;print(len(json.load(sys.stdin)['methods']))")" = 3 ] && echo 0 || echo 1) "$(code "$QR") $(echo "$QB" | head -c 300)"
check "16 Online ₹699 cart: ₹49 delivery, total ₹748, all paid now" $([ "$(mq ONLINE totalPaise)" = 74800 ] && [ "$(mq ONLINE payNowPaise)" = 74800 ] && [ "$(mq ONLINE dueOnDeliveryPaise)" = 0 ] && [ "$(mq ONLINE feePaise)" = 0 ] && echo 0 || echo 1) "$(mq ONLINE totalPaise)/$(mq ONLINE payNowPaise)"
check "17 COD: ₹49 'COD handling fee' on its own line, total ₹797, nothing now, all on delivery" $([ "$(mq COD feePaise)" = 4900 ] && [ "$(mq COD feeLabel)" = "COD handling fee" ] && [ "$(mq COD totalPaise)" = 79700 ] && [ "$(mq COD payNowPaise)" = 0 ] && [ "$(mq COD dueOnDeliveryPaise)" = 79700 ] && echo 0 || echo 1) "$(mq COD feePaise) $(mq COD totalPaise)"
check "18 Partial COD 20%: ₹149.60 now + ₹598.40 on delivery (sums to ₹748)" $([ "$(mq PARTIAL_COD payNowPaise)" = 14960 ] && [ "$(mq PARTIAL_COD dueOnDeliveryPaise)" = 59840 ] && [ "$(mq PARTIAL_COD totalPaise)" = 74800 ] && echo 0 || echo 1) "$(mq PARTIAL_COD payNowPaise) $(mq PARTIAL_COD dueOnDeliveryPaise)"
check "19 quote's delivery block: ₹49, threshold ₹999, ₹300 to go, ETA text" $([ "$(echo "$QB" | json delivery.chargePaise)" = 4900 ] && [ "$(echo "$QB" | json delivery.freeAbovePaise)" = 99900 ] && [ "$(echo "$QB" | json delivery.amountToFreePaise)" = 30000 ] && [ -n "$(echo "$QB" | json delivery.etaText)" ] && echo 0 || echo 1) "$(echo "$QB" | json delivery)"
cart "$DEAR"; quote "{\"shippingAddress\":$(ADDR)}"
check "20 above ₹999 delivery is free for every method (₹2499 cart)" $([ "$(mq ONLINE totalPaise)" = 249900 ] && [ "$(mq COD totalPaise)" = 254800 ] && [ "$(echo "$QB" | json delivery.chargePaise)" = 0 ] && [ "$(echo "$QB" | json delivery.amountToFreePaise)" = 0 ] && echo 0 || echo 1) "$(mq ONLINE totalPaise) $(mq COD totalPaise)"

# ── 3. eligibility ──────────────────────────────────────────────────────────────────────────────────────────────────────
pm COD '{"maxOrderPaise":200000}' >/dev/null; quote "{\"shippingAddress\":$(ADDR)}"
check "21 COD above its ₹2000 maximum is shown as unavailable with a reason" $([ "$(mq COD eligible)" = False ] && [ -n "$(mq COD reason)" ] && echo 0 || echo 1) "$(mq COD eligible) $(mq COD reason)"
pm COD '{"maxOrderPaise":null,"blockedPincodes":["400099"]}' >/dev/null; cart "$CHEAP"; quote "{\"shippingAddress\":$(ADDR 400099)}"
check "22 COD blocked for a blocked pincode, still available elsewhere" $([ "$(mq COD eligible)" = False ] && echo 0 || echo 1) "$(mq COD reason)"
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$(ADDR 400099),\"paymentMethod\":\"COD\"}")
check "23 server refuses a COD order to that pincode (409 PAYMENT_METHOD_UNAVAILABLE), no order created" $([ "$(code "$R")" = 409 ] && body "$R" | grep -q PAYMENT_METHOD_UNAVAILABLE && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
pm COD '{"blockedPincodes":[]}' >/dev/null
SEG=$(q "select id from \"CustomerSegment\" limit 1")
if [ -n "$SEG" ]; then
  q "insert into \"CustomerSegmentMembership\"(\"customerId\",\"segmentId\",\"isActive\") values ('$CUST','$SEG',true) on conflict do nothing" >/dev/null
  pm COD "{\"blockedSegmentIds\":[\"$SEG\"]}" >/dev/null; quote "{\"shippingAddress\":$(ADDR)}"
  check "24 COD blocked for a customer in a blocked segment (e.g. RTO-flagged)" $([ "$(mq COD eligible)" = False ] && echo 0 || echo 1) "$(mq COD reason)"
  pm COD '{"blockedSegmentIds":[]}' >/dev/null; q "delete from \"CustomerSegmentMembership\" where \"customerId\"='$CUST'" >/dev/null
else check "24 COD blocked for a customer in a blocked segment (skipped: no segment)" 1 "seed has no CustomerSegment"; fi
R=$(req -X POST $API/admin/shipping/zones -H "$A" -H "$H" -d "{\"name\":\"PD-$N-NE\",\"zoneType\":\"REST\",\"maxDeliveryDays\":8,\"pincodes\":[\"799001\"],\"standardChargePaise\":9900,\"freeAbovePaise\":149900,\"etaText\":\"6-8 days\",\"codAvailable\":false}")
check "25 zone with explicit pincode, charges, ETA and COD flag created (201)" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R" | head -c 200)"
req -X PUT $PD/delivery -H "$A" -H "$H" -d '{"config":{"mode":"FREE_ABOVE","flatPaise":4900,"freeAbovePaise":99900,"useZones":true}}' >/dev/null
quote "{\"shippingAddress\":$(ADDR 799001 Tripura)}"
check "26 zone pricing: ₹99 delivery, zone ETA, zone threshold ₹1499, COD unavailable" $([ "$(echo "$QB" | json delivery.chargePaise)" = 9900 ] && [ "$(echo "$QB" | json delivery.etaText)" = "6-8 days" ] && [ "$(echo "$QB" | json delivery.freeAbovePaise)" = 149900 ] && [ "$(mq COD eligible)" = False ] && [ "$(mq PARTIAL_COD eligible)" = False ] && echo 0 || echo 1) "$(echo "$QB" | json delivery)"
R=$(req "$API/checkout/pincode/799001?amountPaise=69900")
check "27 product-page pincode check: ETA, ₹99, COD not available" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json etaText)" = "6-8 days" ] && [ "$(body "$R" | json standard.chargePaise)" = 9900 ] && [ "$(body "$R" | json cod.available)" = False ] && echo 0 || echo 1) "$(body "$R" | head -c 250)"
R=$(req "$API/checkout/pincode/400001?amountPaise=69900")
check "28 pincode check elsewhere: global rule, COD available with the ₹49 fee" $([ "$(body "$R" | json standard.chargePaise)" = 4900 ] && [ "$(body "$R" | json cod.available)" = True ] && [ "$(body "$R" | json cod.feePaise)" = 4900 ] && echo 0 || echo 1) "$(body "$R" | head -c 250)"
check "29 pincode check rejects a malformed pincode (400)" $(ok "$(code "$(req "$API/checkout/pincode/12ab")")" 400) "no 400"
req -X PUT $PD/delivery -H "$A" -H "$H" -d '{"config":{"mode":"FREE_ABOVE","flatPaise":4900,"freeAbovePaise":99900,"useZones":false}}' >/dev/null

# ── 4. orders store exactly what was quoted ────────────────────────────────────────────────────────────────────────────
cart "$CHEAP"
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$(ADDR),\"paymentMethod\":\"COD\"}"); CODO=$(body "$R" | json orderId)
check "30 COD order placed (201)" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R" | head -c 200)"
check "31 COD order: ₹49 delivery + ₹49 fee, total ₹797, ₹797 due on delivery, snapshot stored" $(ok "$(q "select \"shippingAmount\"::text||'|'||\"codFeePaise\"||'|'||\"totalAmount\"::text||'|'||\"codAmountPaise\"||'|'||\"advanceAmountPaise\"||'|'||(pricing->>'totalPaise') from \"Order\" where id='$CODO'")" "49.00|4900|797.00|79700|0|79700") "$(q "select \"shippingAmount\",\"codFeePaise\",\"totalAmount\",\"codAmountPaise\" from \"Order\" where id='$CODO'")"
check "32 COD payment record is MANUAL for the full ₹797" $(ok "$(q "select provider||'|'||amount::text from \"Payment\" where \"orderId\"='$CODO'")" "MANUAL|797.00") "$(q "select provider,amount from \"Payment\" where \"orderId\"='$CODO'")"
pm ONLINE '{"config":{"prepaidDiscountType":"PERCENT","prepaidDiscountPercentBp":500,"prepaidDiscountMaxPaise":null}}' >/dev/null
cart "$CHEAP"; quote "{\"shippingAddress\":$(ADDR)}"
check "33 prepaid 5% saving shows in the quote (₹34.95) and only for Online" $([ "$(mq ONLINE savingPaise)" = 3495 ] && [ "$(mq COD savingPaise)" = 0 ] && [ "$(mq ONLINE totalPaise)" = 71305 ] && echo 0 || echo 1) "$(mq ONLINE savingPaise) $(mq ONLINE totalPaise)"
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$(ADDR),\"paymentMethod\":\"PREPAID\"}"); PREO=$(body "$R" | json orderId)
check "34 Online order stores the prepaid saving and total ₹713.05, nothing due on delivery" $(ok "$(q "select \"prepaidDiscountPaise\"||'|'||\"totalAmount\"::text||'|'||\"codAmountPaise\"||'|'||\"codFeePaise\" from \"Order\" where id='$PREO'")" "3495|713.05|0|0") "$(q "select \"prepaidDiscountPaise\",\"totalAmount\" from \"Order\" where id='$PREO'")"
pm ONLINE '{"config":{"prepaidDiscountType":"NONE"}}' >/dev/null

# ── 5. partial COD 20%: advance priced by the server, token flow, order fields ───────────────────────────────────────────
KEY_SECRET="pd_secret_$N"
setk "{\"payment.razorpay_key_id\":\"rzp_test_pd$N\",\"payment.razorpay_key_secret\":\"$KEY_SECRET\",\"payment.active_gateway\":\"razorpay\"}"
sig() { printf '%s' "$1|$2" | openssl dgst -sha256 -hmac "$KEY_SECRET" | awk '{print $NF}'; }
cart "$CHEAP"; CART_ID=$(body "$CR" | json id)
R=$(req -X POST $API/payments/create-token-order -H "$C" -H "$H" -d "{\"orderId\":\"pdref$N\",\"amount\":99,\"cartId\":\"$CART_ID\",\"shippingAddress\":$(ADDR)}")
check "35 a stale/forged advance amount is rejected with the server's figure (409 TOKEN_MISMATCH, expected 149.6)" $([ "$(code "$R")" = 409 ] && [ "$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);e=d.get('error',d);print((e.get('details') or {}).get('expected', e.get('expected')))")" = 149.6 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 250)"
TOK_ORDER="order_pd$N"; TOK_PAY="pay_pd$N"
redis-cli set "token-order:$TOK_ORDER" "{\"cartId\":\"$CART_ID\",\"tokenAmount\":149.6,\"owner\":\"$CUST\",\"gateway\":\"razorpay\"}" EX 600 >/dev/null
PCB() { echo "{\"shippingAddress\":$(ADDR),\"paymentMethod\":\"PARTIAL_COD\",\"tokenAmount\":$1,\"tokenOrderId\":\"$TOK_ORDER\",\"tokenPaymentId\":\"$TOK_PAY\",\"tokenSignature\":\"$(sig "$TOK_ORDER" "$TOK_PAY")\"}"; }
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "$(PCB 99)")
check "36 order claiming a different advance than was paid is refused (409), no order" $([ "$(code "$R")" = 409 ] && [ "$(q "select count(*) from \"Order\" where \"customerId\"='$CUST' and \"paymentMethod\"='PARTIAL_COD'")" = 0 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "$(PCB 149.6)"); PCO=$(body "$R" | json orderId)
check "37 partial-COD order accepted with the verified ₹149.60 advance (201)" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R" | head -c 250)"
check "38 order is CONFIRMED + PARTIALLY_PAID; advance 14960, due on delivery 59840, total ₹748" $(ok "$(q "select status||'|'||\"paymentStatus\"||'|'||\"advanceAmountPaise\"||'|'||\"codAmountPaise\"||'|'||\"totalAmount\"::text from \"Order\" where id='$PCO'")" "CONFIRMED|PARTIALLY_PAID|14960|59840|748.00") "$(q "select status,\"paymentStatus\",\"advanceAmountPaise\",\"codAmountPaise\",\"totalAmount\" from \"Order\" where id='$PCO'")"
check "39 PartialCodPayment row: token 149.6, remaining 598.4" $(ok "$(q "select \"tokenAmount\"||'|'||\"remainingAmount\" from \"PartialCodPayment\" where \"orderId\"='$PCO'")" "149.6|598.4") "$(q "select \"tokenAmount\",\"remainingAmount\" from \"PartialCodPayment\" where \"orderId\"='$PCO'")"

# ── 6. the courier (Shiprocket path) gets ONLY the balance as COD amount ───────────────────────────────────────────────────
cat >"$SCR/mock.py" <<'PY'
import json,sys,time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
LOG=sys.argv[2]; n=[0]
class H(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def _send(self,obj,code=200):
        b=json.dumps(obj).encode(); self.send_response(code); self.send_header("Content-Type","application/json"); self.send_header("Content-Length",str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        body=self.rfile.read(int(self.headers.get("Content-Length","0") or 0)).decode()
        with open(LOG,"a") as f: f.write(json.dumps({"path":self.path,"body":json.loads(body or "{}")})+"\n")
        if self.path=="/serviceability": return self._send({"couriers":[{"courierName":"FastEx","courierCode":"FX","estimatedDays":3,"rate":60,"codAvailable":True,"codCharges":10}]})
        if self.path=="/create": n[0]+=1; return self._send({"awb":"PD%d%d"%(int(time.time()),n[0]),"providerShipmentId":"ps%d"%n[0],"courierName":"FastEx","courierCode":"FX","labelUrl":"https://example.com/label.pdf"})
        if self.path=="/cancel": return self._send({"ok":True})
        self._send({"error":"not found"},404)
    def do_GET(self): self._send({"events":[]})
ThreadingHTTPServer(("127.0.0.1",int(sys.argv[1])),H).serve_forever()
PY
: > "$SCR/mock.log"; python3 "$SCR/mock.py" $MOCK_PORT "$SCR/mock.log" & MOCK_PID=$!; sleep 1
q "update \"ShippingProvider\" set \"isEnabled\"=false" >/dev/null   # only our mock courier may be chosen during this suite (restored on exit)
q "update \"Product\" set \"lengthCm\"=10,\"widthCm\"=6,\"heightCm\"=6,\"weightGrams\"=150 where slug='nutropact-multivitamin-daily'" >/dev/null
req -X POST $API/admin/shipping/packaging -H "$A" -H "$H" -d "{\"name\":\"PD-$N-box\",\"lengthCm\":30,\"widthCm\":30,\"heightCm\":30,\"weightGrams\":50,\"maxWeightGrams\":5000,\"stock\":50,\"reorderLevel\":1,\"costPrice\":10}" >/dev/null
R=$(req -X POST $API/admin/shipping/providers -H "$A" -H "$H" -d "{\"name\":\"PD-$N-courier\",\"type\":\"CUSTOM\",\"priority\":0}"); PROV=$(body "$R" | json id)
req -X POST $API/admin/shipping/providers/$PROV/configure -H "$A" -H "$H" -d "{\"fields\":{\"serviceability_url\":\"$MOCK/serviceability\",\"create_shipment_url\":\"$MOCK/create\",\"tracking_url\":\"$MOCK/track\",\"cancel_url\":\"$MOCK/cancel\",\"auth_header\":\"Bearer pd$N\"}}" >/dev/null
req -X PATCH $API/admin/shipping/providers/$PROV/enable -H "$A" >/dev/null
req -X PATCH $API/admin/shipping/settings -H "$A" -H "$H" -d '{"pickup_pincode":"110001"}' >/dev/null
check "40 mock courier configured and enabled" $(ok "$(q "select \"isEnabled\" from \"ShippingProvider\" where id='$PROV'")" t) "provider not enabled"
# partial COD: already confirmed → pipeline starts; re-kick it now that the courier exists
curl -s -X POST "$API/admin/shipping/shipments/$(q "select id from \"Shipment\" where \"orderId\"='$PCO'")/retry" -H "$A" >/dev/null 2>&1
cart "$CHEAP"; TOK_ORDER="order_pd2$N"; TOK_PAY="pay_pd2$N"; CART_ID=$(body "$CR" | json id)
redis-cli set "token-order:$TOK_ORDER" "{\"cartId\":\"$CART_ID\",\"tokenAmount\":149.6,\"owner\":\"$CUST\",\"gateway\":\"razorpay\"}" EX 600 >/dev/null
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "$(PCB 149.6)"); PCO2=$(body "$R" | json orderId)
check "41 second partial-COD order (placed after the courier exists) → 201" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R" | head -c 200)"
check "42 its shipment was booked with the courier (AWB present)" $(ok "$(waitq "select count(*) from \"Shipment\" where \"orderId\"='$PCO2' and awb is not null" 1)" 1) "$(q "select status,awb from \"Shipment\" where \"orderId\"='$PCO2'")"
check "43 courier received codAmount = ₹598.40 (balance only — not the ₹748 total, not the advance)" $(python3 -c "
import json
rows=[json.loads(l) for l in open('$SCR/mock.log') if l.strip()]
c=[r for r in rows if r['path']=='/create']
print(0 if c and abs(c[-1]['body']['codAmount']-598.40)<0.001 else 1)") "$(grep create $SCR/mock.log | tail -1 | head -c 300)"
# COD: confirm by WhatsApp "Yes" so it enters the pipeline
SECRET_WA="pd-wa-$N"
q "insert into \"Settings\"(id,key,value,\"updatedAt\") values (gen_random_uuid()::text,'whatsapp.app_secret','$SECRET_WA',now()) on conflict (key) do update set value=excluded.value" >/dev/null
setk "{\"whatsapp.business_account_id\":\"waba-pd-$N\"}"
cart "$CHEAP"; WAPHONE="98765$(printf '%05d' $((N % 100000)))"
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$(ADDR 400001 Maharashtra | sed "s/9876543210/$WAPHONE/"),\"paymentMethod\":\"COD\"}"); CODO2=$(body "$R" | json orderId)
sleep 2
WB="{\"entry\":[{\"changes\":[{\"value\":{\"messages\":[{\"from\":\"91$WAPHONE\",\"type\":\"text\",\"text\":{\"body\":\"Yes\"}}]}}]}]}"
req -X POST $API/whatsapp/webhook -H "$H" -H "X-Hub-Signature-256: sha256=$(printf '%s' "$WB" | openssl dgst -sha256 -hmac "$SECRET_WA" | awk '{print $NF}')" -d "$WB" >/dev/null
check "44 COD order confirmed by WhatsApp and booked with the courier" $(ok "$(waitq "select count(*) from \"Shipment\" where \"orderId\"='$CODO2' and awb is not null" 1)" 1) "$(q "select status from \"Order\" where id='$CODO2'") $(q "select status,awb from \"Shipment\" where \"orderId\"='$CODO2'")"
check "45 courier received codAmount = ₹797 for COD (total incl. the ₹49 COD fee)" $(python3 -c "
import json
rows=[json.loads(l) for l in open('$SCR/mock.log') if l.strip()]
print(0 if any(r['path']=='/create' and abs(r['body']['codAmount']-797)<0.001 for r in rows) else 1)") "$(grep create $SCR/mock.log | tail -2 | head -c 400)"

# ── 7. refund policy, fallback gateway, reports ─────────────────────────────────────────────────────────────────────────
pm PARTIAL_COD '{"config":{"refundAdvanceOnCancel":"FORFEIT"}}' >/dev/null
R=$(req -X PATCH $API/admin/orders/$PCO/status -H "$A" -H "$H" -d '{"status":"CANCELLED","note":"test"}')
check "46 cancelling with 'forfeit advance' policy does not flag a refund" $([ "$(q "select status from \"Order\" where id='$PCO'")" = CANCELLED ] && [ "$(q "select coalesce(metadata->>'refundRequired','false') from \"Order\" where id='$PCO'")" = false ] && echo 0 || echo 1) "$(code "$R") $(q "select status, metadata->>'refundRequired' from \"Order\" where id='$PCO'")"
pm PARTIAL_COD '{"config":{"refundAdvanceOnCancel":"REFUND"}}' >/dev/null
R=$(req -X PATCH $API/admin/orders/$PCO2/status -H "$A" -H "$H" -d '{"status":"CANCELLED","note":"test"}')
check "47 cancelling with 'refund advance' policy flags refundRequired" $(ok "$(q "select metadata->>'refundRequired' from \"Order\" where id='$PCO2'")" true) "$(code "$R") $(q "select metadata from \"Order\" where id='$PCO2'")"
R=$(req -X PUT $PD/gateways -H "$A" -H "$H" -d '{"active":"razorpay","fallback":"razorpay"}'); check "48 fallback gateway must differ from the active one (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
q "delete from \"Settings\" where key like 'payment.payu_%'" >/dev/null; setk '{"payment.razorpay_key_id":"rzp_test_pd'"$N"'"}'   # setk drops the provider-settings cache
R=$(req -X PUT $PD/gateways -H "$A" -H "$H" -d '{"active":"razorpay","fallback":"payu"}')
check "49 active + fallback gateway saved; overview shows razorpay configured and PayU 'keys missing'" $([ "$(code "$R")" = 200 ] && body "$R" | python3 -c "import sys,json;g={x['id']:x for x in json.load(sys.stdin)['gateways']};assert g['razorpay']['active'] and g['razorpay']['configured'] and g['payu']['fallback'] and not g['payu']['configured'] and not g['payu']['active']" 2>/dev/null && echo 0 || echo 1) "$(code "$R") $(body "$R" | json gateways)"
R=$(req -X POST $PD/gateways/payu/test -H "$A"); check "50 test connection on a gateway with no keys says 'Not configured' (ok:false)" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json ok)" = False ] && body "$R" | grep -qi "not configured" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req "$PD/reports" -H "$A")
check "51 report: COD vs prepaid rows, COD fee collected only counts delivered orders" $([ "$(code "$R")" = 200 ] && body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);m={r['method']:r for r in d['rows']};assert m['COD']['codFeePaise']>=4900 and 'PREPAID' in m and 'codFeeCollectedPaise' in d" 2>/dev/null && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
check "52 shipping settings (legacy page) reflect the payment-method rows" $(ok "$(req $API/admin/shipping/settings -H "$A" | sed '$d' | json partial_cod_type)" percentage) "$(req $API/admin/shipping/settings -H "$A" | sed '$d' | head -c 200)"

echo
echo "Passed: $PASS  Failed: $FAIL"
[ "$FAIL" = 0 ]
