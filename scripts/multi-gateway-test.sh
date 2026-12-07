#!/usr/bin/env bash
# Multi-gateway payments + SMS + WhatsApp provider suite. Every provider call is routed to a local MOCK server (:4598) via the test-only
# PROVIDER_MOCK_BASE_URL (ignored in production), so payload shapes, signatures and flows are asserted without real credentials.
# Requires: API on :3001 started with PROVIDER_MOCK_BASE_URL=http://127.0.0.1:4598 (ci-test-all.sh does this), admin on :3002 for the UI checks,
# psql + node + python3 + playwright (global).
API=${API:-http://localhost:3001/api/v1}; AD=${AD:-http://localhost:3002}; MOCK=http://127.0.0.1:4598
PASS=0; FAIL=0
check() { if [ "$2" = 0 ]; then PASS=$((PASS+1)); echo "PASS  $1"; else FAIL=$((FAIL+1)); echo "FAIL  $1 :: $3"; fi; }
json() { python3 -c "import sys,json
try: d=json.load(sys.stdin)
except Exception: print(''); sys.exit()
for k in sys.argv[1].split('.'):
  if isinstance(d,list): d=d[int(k)] if k.isdigit() and int(k)<len(d) else None
  elif isinstance(d,dict): d=d.get(k)
  else: d=None
  if d is None: break
print('' if d is None else (json.dumps(d) if isinstance(d,(dict,list)) else d))" "$1"; }
req() { curl -s -w '\n%{http_code}' "$@"; }
body() { sed '$d' <<<"$1"; }
code() { tail -n1 <<<"$1"; }
H='Content-Type: application/json'
export NODE_PATH="$(npm root -g 2>/dev/null):/usr/lib/node_modules${NODE_PATH:+:$NODE_PATH}"
cd "$(dirname "$0")/.."
DBURL=${DATABASE_URL:-$(grep -m1 '^DATABASE_URL=' .env 2>/dev/null | cut -d= -f2- | tr -d '"')}
sql() { psql "$DBURL" -tA -c "$1" 2>&1; }
SUF=$(date +%s)
D=$(mktemp -d); trap 'kill $MOCKPID 2>/dev/null; rm -rf $D' EXIT

# ─────────────── mock provider server ───────────────
cat > $D/mock.js <<'JS'
const http = require('http'); let log = []; let paid = false; let seq = Date.now() % 100000 * 10; const orders = {};
http.createServer((rq, rs) => {
  let b = ''; rq.on('data', (c) => (b += c)); rq.on('end', () => {
    const u = new URL(rq.url, 'http://x'); const send = (o, s = 200) => { rs.writeHead(s, { 'content-type': 'application/json' }); rs.end(JSON.stringify(o)); };
    if (u.pathname === '/__log') return send(log);
    if (u.pathname === '/__reset') { log = []; return send({}); }
    if (u.pathname === '/__set') { paid = u.searchParams.get('paid') === '1'; return send({ paid }); }
    const [, host, ...rest] = u.pathname.split('/'); const path = '/' + rest.join('/');
    let json = null; try { json = JSON.parse(b); } catch {}
    log.push({ host, path, method: rq.method, headers: rq.headers, body: b, json, query: Object.fromEntries(u.searchParams) });
    if (/cashfree/.test(host)) {
      if (rq.method === 'POST' && path === '/pg/orders') { orders[json.order_id] = json.order_amount; return send({ order_id: json.order_id, cf_order_id: 98765, payment_session_id: 'session_mock_' + json.order_id }); }
      if (/\/payments$/.test(path)) return send([{ payment_status: 'SUCCESS', cf_payment_id: 555000 + (++seq), payment_group: 'upi' }]);
      if (/\/refunds$/.test(path)) return send({ refund_id: json.refund_id, refund_status: 'PENDING' });
      const m = path.match(/^\/pg\/orders\/([^/]+)$/); if (m) return send({ order_id: m[1], order_status: paid ? 'PAID' : 'ACTIVE', order_amount: orders[m[1]] });
    }
    if (/payu/.test(host)) return send({ status: 1, msg: 'Refund request queued', request_id: 'PAYU_RF_1' });
    if (/msg91/.test(host)) return send({ type: 'success', message: 'ok' });
    if (/fast2sms/.test(host)) return send({ return: true, message: ['sent'] });
    if (/twilio/.test(host)) return send({ sid: 'SMmock' }, 201);
    if (/aisensy/.test(host)) return send({ id: 'ais-1' });
    if (/wati/.test(host)) return send({ result: true, id: 'wati-1' });
    if (/interakt/.test(host)) return send({ result: true, id: 'ik-1' });
    if (/facebook/.test(host)) return send({ messages: [{ id: 'wamid.mock' }] });
    send({});
  });
}).listen(4598, '127.0.0.1');
JS
node $D/mock.js & MOCKPID=$!; sleep 1
mlog() { curl -s $MOCK/__log; }
mreset() { curl -s $MOCK/__reset >/dev/null; }
# last logged request whose host+path match → print field (dot path) of it
mlast() { mlog | python3 -c "import sys,json,re
l=[x for x in json.load(sys.stdin) if re.search(sys.argv[1],x['host']+x['path'])]
if not l: print(''); sys.exit()
d=l[-1]
for k in sys.argv[2].split('.'):
  d=d.get(k) if isinstance(d,dict) else (d[int(k)] if isinstance(d,list) and k.isdigit() and int(k)<len(d) else None)
  if d is None: break
print('' if d is None else (json.dumps(d) if isinstance(d,(dict,list)) else d))" "$1" "$2"; }
mcount() { mlog | python3 -c "import sys,json,re;print(len([x for x in json.load(sys.stdin) if re.search(sys.argv[1],x['host']+x['path'])]))" "$1"; }

# start from a clean provider configuration so the "unconfigured" checks are meaningful and re-runs are idempotent
sql "delete from \"Settings\" where key like 'payment.cashfree_%' or key like 'payment.payu_%' or key like 'payment.ccavenue_%' or key='payment.active_gateway' or key like 'sms.%' or key like 'whatsapp.aisensy_%' or key like 'whatsapp.wati_%' or key like 'whatsapp.interakt_%' or key='whatsapp.active_provider' or key='admin.alert_phone'" >/dev/null
redis-cli --scan --pattern "rl:SETTINGS_WRITE*" 2>/dev/null | xargs -r redis-cli del >/dev/null 2>&1
# ─────────────── helpers ───────────────
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); ADMIN=$(body "$R" | json accessToken); A="Authorization: Bearer $ADMIN"
check "0 admin login" $([ -n "$ADMIN" ] && echo 0 || echo 1)
setk() { redis-cli --scan --pattern "rl:SETTINGS_WRITE*" 2>/dev/null | xargs -r redis-cli del >/dev/null 2>&1; req -X PATCH $API/admin/settings -H "$A" -H "$H" -d "$1"; }
EMAIL="mg-$(date +%s)@example.com"
R=$(req -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Gate\",\"lastName\":\"Way\",\"email\":\"$EMAIL\",\"phone\":\"9$(date +%s | tail -c 10)\",\"password\":\"Test@123456\",\"marketingConsent\":false,\"whatsappConsent\":false}")
C="Authorization: Bearer $(body "$R" | json accessToken)"
VARIANT=$(curl -s $API/products/nutropact-whey-protein-gold | json variants.0.id)
sql "update \"Inventory\" set quantity=greatest(quantity,500), \"reservedQuantity\"=0 where \"variantId\"='$VARIANT'" >/dev/null  # orders consume stock; keep re-runs possible
ADDR='{"firstName":"Gate","lastName":"Way","addressLine1":"1 MG Road","city":"Mumbai","state":"Maharashtra","pincode":"400001","country":"IN","phone":"9876543210"}'
mkorder() { # → sets OID ONUM
  req -X POST $API/cart/items -H "$H" -H "$C" -d "{\"variantId\":\"$VARIANT\",\"quantity\":1}" >/dev/null
  local r; r=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"billingAddress\":$ADDR}"); OID=$(body "$r" | json orderId); ONUM=$(body "$r" | json orderNumber)
}
pstat() { sql "select \"paymentStatus\" from \"Order\" where id='$1'"; }
pcreate() { req -X POST $API/payments/create-order -H "$C" -H "$H" -d "{\"orderId\":\"$1\"}"; }
node_ccav() { node -e "const c=require('node:crypto');const k=c.createHash('md5').update(process.argv[2]).digest();const iv=Buffer.from([...Array(16).keys()]);
if(process.argv[1]==='enc'){const x=c.createCipheriv('aes-128-cbc',k,iv);console.log(x.update(process.argv[3],'utf8','hex')+x.final('hex'))}else{const x=c.createDecipheriv('aes-128-cbc',k,iv);console.log(x.update(process.argv[3],'hex','utf8')+x.final('utf8'))}" "$@"; }
sha512() { python3 -c "import sys,hashlib;print(hashlib.sha512(sys.argv[1].encode()).hexdigest())" "$1"; }
hmac64() { python3 -c "import sys,hmac,hashlib,base64;print(base64.b64encode(hmac.new(sys.argv[1].encode(),sys.stdin.buffer.read(),hashlib.sha256).digest()).decode())" "$1"; }

# ═════════ PAYMENTS: default + unconfigured ═════════
setk '{"payment.active_gateway":"razorpay"}' >/dev/null
R=$(req $API/payments/gateway-info); check "1 gateway-info is public; default razorpay/sdk" $([ "$(body "$R" | json gateway)" = razorpay ] && [ "$(body "$R" | json mode)" = sdk ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"
mkorder; check "2 test order created" $([ -n "$OID" ] && echo 0 || echo 1) "$OID"
R=$(pcreate $OID); check "3 razorpay unconfigured → 503 'Payment not configured'" $([ "$(code "$R")" = 503 ] && body "$R" | grep -q "Payment not configured" && echo 0 || echo 1) "$(code "$R") $(body "$R")"
R=$(setk '{"payment.active_gateway":"stripe"}'); check "4 invalid active_gateway → 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
setk '{"payment.active_gateway":"cashfree"}' >/dev/null
R=$(req $API/payments/gateway-info); check "5 gateway-info after switch: cashfree/sdk (instant, no restart)" $([ "$(body "$R" | json gateway)" = cashfree ] && [ "$(body "$R" | json mode)" = sdk ] && echo 0 || echo 1) "$(body "$R")"
R=$(pcreate $OID); check "6 cashfree unconfigured → 503" $([ "$(code "$R")" = 503 ] && echo 0 || echo 1) "$(code "$R")"

# ═════════ CASHFREE ═════════
setk '{"payment.cashfree_app_id":"CF_APP_ID_TEST_1234","payment.cashfree_secret_key":"cf_secret_test_abcdef123456","payment.cashfree_webhook_secret":"cf_whsec_test_987654","payment.cashfree_env":"sandbox"}' >/dev/null
R=$(req $API/payments/gateway-info); check "7 gateway-info publicKey = cashfree app id only (no secret)" $([ "$(body "$R" | json publicKey)" = CF_APP_ID_TEST_1234 ] && ! body "$R" | grep -q cf_secret && echo 0 || echo 1) "$(body "$R")"
SET=$(curl -s $API/admin/settings -H "$A")
check "8 secrets masked in settings GET" $(echo "$SET" | grep -q cf_secret_test_abcdef123456 && echo 1 || echo 0) "plaintext leaked"
RAW=$(sql "select value from \"Settings\" where key='payment.cashfree_secret_key'")
check "9 secret encrypted at rest (DB value ≠ plaintext)" $([ -n "$RAW" ] && [ "$RAW" != cf_secret_test_abcdef123456 ] && echo 0 || echo 1) "$RAW"
mreset; R=$(pcreate $OID); CFOID=$(body "$R" | json gatewayOrderId)
check "10 cashfree create-order → sdk mode + payment_session_id" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json gateway)" = cashfree ] && [ "$(body "$R" | json mode)" = sdk ] && [ "$(body "$R" | json checkoutData.paymentSessionId)" = "session_mock_$CFOID" ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"
check "11 cashfree request: sandbox host, x-client-id/secret/api-version headers, rupee amount" $([ "$(mlast 'cashfree.*/pg/orders$' host)" = sandbox.cashfree.com ] && [ "$(mlast 'cashfree.*/pg/orders$' headers.x-client-id)" = CF_APP_ID_TEST_1234 ] && [ "$(mlast 'cashfree.*/pg/orders$' headers.x-client-secret)" = cf_secret_test_abcdef123456 ] && [ -n "$(mlast 'cashfree.*/pg/orders$' headers.x-api-version)" ] && [ "$(mlast 'cashfree.*/pg/orders$' json.order_currency)" = INR ] && echo 0 || echo 1) "$(mlog | head -c 600)"
TOT=$(sql "select amount from \"Payment\" where \"orderId\"='$OID' order by \"createdAt\" desc limit 1")
check "12 cashfree order_amount sent in RUPEES = order total" $(python3 -c "import sys;print(0 if abs(float('$(mlast 'cashfree.*/pg/orders$' json.order_amount)')-float('$TOT'))<0.01 else 1)") "$(mlast 'cashfree.*/pg/orders$' json.order_amount) vs $TOT"
curl -s "$MOCK/__set?paid=0" >/dev/null
R=$(req -X POST $API/payments/verify-gateway -H "$C" -H "$H" -d "{\"orderId\":\"$OID\",\"gatewayOrderId\":\"$CFOID\"}"); check "13 verify-gateway while unpaid → 400, order stays unpaid" $([ "$(code "$R")" = 400 ] && [ "$(pstat $OID)" != PAID ] && echo 0 || echo 1) "$(code "$R") $(pstat $OID)"
curl -s "$MOCK/__set?paid=1" >/dev/null
R=$(req -X POST $API/payments/verify-gateway -H "$C" -H "$H" -d "{\"orderId\":\"$OID\",\"gatewayOrderId\":\"$CFOID\"}"); check "14 verify-gateway when gateway says PAID → order PAID" $([ "$(code "$R")" = 200 ] && [ "$(pstat $OID)" = PAID ] && echo 0 || echo 1) "$(code "$R") $(body "$R") $(pstat $OID)"
R=$(req -X POST $API/payments/verify-gateway -H "$C" -H "$H" -d "{\"orderId\":\"$OID\",\"gatewayOrderId\":\"$CFOID\"}"); check "15 verify-gateway idempotent" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R")"
OIDCF1=$OID
check "16 payment row has provider CASHFREE + providerPaymentId from gateway" $([[ "$(sql "select provider||':'||\"providerPaymentId\" from \"Payment\" where \"orderId\"='$OID' and status='CAPTURED' limit 1")" == CASHFREE:[0-9]* ]] && echo 0 || echo 1) "$(sql "select provider,status,\"providerPaymentId\" from \"Payment\" where \"orderId\"='$OID'")"

# webhook: signature checks
mkorder; OID2=$OID; curl -s "$MOCK/__set?paid=0" >/dev/null; R=$(pcreate $OID2); CFOID2=$(body "$R" | json gatewayOrderId)
AMT2=$(sql "select amount from \"Payment\" where \"orderId\"='$OID2' order by \"createdAt\" desc limit 1")
WB="{\"type\":\"PAYMENT_SUCCESS_WEBHOOK\",\"data\":{\"order\":{\"order_id\":\"$CFOID2\",\"order_amount\":$AMT2},\"payment\":{\"cf_payment_id\":8$SUF,\"payment_group\":\"upi\",\"payment_amount\":$AMT2}}}"
R=$(req -X POST $API/payments/webhook -H "$H" -H "x-webhook-signature: bm90LXRoZS1yaWdodC1zaWc=" -d "$WB"); check "17 cashfree webhook bad signature → 401" $([ "$(code "$R")" = 401 ] && [ "$(pstat $OID2)" != PAID ] && echo 0 || echo 1) "$(code "$R")"
SIG=$(printf '%s' "$WB" | hmac64 cf_whsec_test_987654)
R=$(req -X POST $API/payments/webhook -H "$H" -H "x-webhook-signature: $SIG" -d "$WB"); check "18 cashfree webhook valid signature → order PAID" $([ "$(code "$R")" = 200 ] && [ "$(pstat $OID2)" = PAID ] && echo 0 || echo 1) "$(code "$R") $(pstat $OID2)"
mkorder; OID3=$OID; R=$(pcreate $OID3); CFOID3=$(body "$R" | json gatewayOrderId)
WB3="{\"type\":\"PAYMENT_SUCCESS_WEBHOOK\",\"data\":{\"order\":{\"order_id\":\"$CFOID3\"},\"payment\":{\"cf_payment_id\":9$SUF,\"payment_amount\":1.00}}}"
SIG3=$(printf '%s' "$WB3" | hmac64 cf_whsec_test_987654); R=$(req -X POST $API/payments/webhook -H "$H" -H "x-webhook-signature: $SIG3" -d "$WB3")
check "19 cashfree webhook with wrong amount does NOT mark paid" $([ "$(pstat $OID3)" != PAID ] && echo 0 || echo 1) "$(code "$R") $(pstat $OID3)"
# refund via cashfree
mreset; R=$(req -X POST $API/admin/payments/$OIDCF1/refund -H "$A" -H "$H" -d '{"amount":1,"reason":"test refund"}')
check "20 refund routed to Cashfree: POST /orders/{id}/refunds (rupees) → pending" $([ "$(code "$R")" = 201 ] && [ "$(mlast 'cashfree.*/refunds$' json.refund_amount)" = 1.0 -o "$(mlast 'cashfree.*/refunds$' json.refund_amount)" = 1 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200) :: $(mlast 'cashfree.*/refunds$' body)"

# test-gateway
R=$(req -X POST $API/admin/payments/test-gateway -H "$A" -H "$H" -d '{"gateway":"cashfree"}'); check "21 Save & Test (cashfree) creates a ₹1 test order" $([ "$(code "$R")" -lt 300 ] && [ "$(body "$R" | json ok)" = True ] && [ "$(mlast 'cashfree.*/pg/orders$' json.order_amount)" = 1 -o "$(mlast 'cashfree.*/pg/orders$' json.order_amount)" = 1.0 ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"
R=$(req -X POST $API/admin/payments/test-gateway -H "$H" -d '{}'); check "22 test-gateway requires admin auth" $([ "$(code "$R")" = 401 ] && echo 0 || echo 1) "$(code "$R")"

# ═════════ PAYU ═════════
setk '{"payment.active_gateway":"payu"}' >/dev/null
mkorder; OIDP=$OID; R=$(pcreate $OIDP); check "23 payu unconfigured → 503" $([ "$(code "$R")" = 503 ] && echo 0 || echo 1) "$(code "$R")"
setk '{"payment.payu_merchant_key":"PAYUKEY1","payment.payu_merchant_salt":"PAYUSALT_secret_1","payment.payu_env":"test"}' >/dev/null
R=$(pcreate $OIDP); P="$(body "$R")"
check "24 payu create-order → redirect mode, test.payu.in/_payment, form fields" $([ "$(code "$R")" = 200 ] && [ "$(echo "$P" | json mode)" = redirect ] && [ "$(echo "$P" | json paymentUrl)" = https://test.payu.in/_payment ] && [ -n "$(echo "$P" | json checkoutData.hash)" ] && echo 0 || echo 1) "$(code "$R") $P"
TX=$(echo "$P" | json checkoutData.txnid); PA=$(echo "$P" | json checkoutData.amount); PI=$(echo "$P" | json checkoutData.productinfo); FN=$(echo "$P" | json checkoutData.firstname); PE=$(echo "$P" | json checkoutData.email)
EXP=$(sha512 "PAYUKEY1|$TX|$PA|$PI|$FN|$PE|||||||||||PAYUSALT_secret_1")
check "25 payu request hash = sha512(key|txnid|amount|productinfo|firstname|email|udf×…|salt)" $([ "$(echo "$P" | json checkoutData.hash)" = "$EXP" ] && echo 0 || echo 1) "got $(echo "$P" | json checkoutData.hash | head -c 20) want ${EXP:0:20}"
check "26 payu amount in rupees (2 dp) = order total; secret salt not in response" $([ "$PA" = "$(python3 -c "print('%.2f'%float('$(sql "select amount from \"Payment\" where \"orderId\"='$OIDP' order by \"createdAt\" desc limit 1")'))")" ] && ! echo "$P" | grep -q PAYUSALT && echo 0 || echo 1) "$PA"
retf() { # status → form body for the PayU return/webhook (reverse hash)
  local st=$1 h; h=$(sha512 "PAYUSALT_secret_1|$st|||||||||||$PE|$FN|$PI|$PA|$TX|PAYUKEY1")
  echo "mihpayid=4$SUF&mode=UPI&status=$st&key=PAYUKEY1&txnid=$TX&amount=$PA&productinfo=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$PI")&firstname=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$FN")&email=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$PE")&hash=$h"
}
BAD=$(retf success | sed 's/hash=.*/hash=deadbeef/')
O=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -X POST "$API/payments/return?gateway=payu" -d "$BAD"); check "27 payu return with tampered hash → redirect to failure page, not paid" $(echo "$O" | grep -q "^30[0-9] .*payment=failed" && [ "$(pstat $OIDP)" != PAID ] && echo 0 || echo 1) "$O $(pstat $OIDP)"
O=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -X POST "$API/payments/return?gateway=payu" -d "$(retf success)"); check "28 payu return valid → order PAID + redirect to success page" $(echo "$O" | grep -q "^30[0-9] .*/checkout/success/" && [ "$(pstat $OIDP)" = PAID ] && echo 0 || echo 1) "$O $(pstat $OIDP)"
mkorder; OIDP2=$OID; P2=$(body "$(pcreate $OIDP2)"); TX2=$(echo "$P2" | json checkoutData.txnid); PA2=$(echo "$P2" | json checkoutData.amount); PI2=$(echo "$P2" | json checkoutData.productinfo); FN2=$(echo "$P2" | json checkoutData.firstname); PE2=$(echo "$P2" | json checkoutData.email)
enc() { python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$1"; }
HW=$(sha512 "PAYUSALT_secret_1|success|||||||||||$PE2|$FN2|$PI2|$PA2|$TX2|PAYUKEY1")
R=$(req -X POST $API/payments/webhook -d "mihpayid=5$SUF&mode=UPI&status=success&key=PAYUKEY1&txnid=$TX2&amount=$PA2&productinfo=$(enc "$PI2")&firstname=$(enc "$FN2")&email=$(enc "$PE2")&hash=$HW")
check "29 payu webhook (form body hash) valid → order PAID" $([ "$(code "$R")" = 200 ] && [ "$(pstat $OIDP2)" = PAID ] && echo 0 || echo 1) "$(code "$R") $(pstat $OIDP2)"
R=$(req -X POST $API/payments/webhook -d "mihpayid=1&status=success&key=PAYUKEY1&txnid=$TX2&amount=1.00&hash=deadbeef"); check "30 payu webhook with bad hash → 401" $([ "$(code "$R")" = 401 ] && echo 0 || echo 1) "$(code "$R")"
mreset; R=$(req -X POST $API/admin/payments/$OIDP/refund -H "$A" -H "$H" -d '{"amount":1,"reason":"payu refund"}')
RH=$(sha512 "PAYUKEY1|cancel_refund_transaction|4$SUF|PAYUSALT_secret_1")
check "31 payu refund → postservice cancel_refund_transaction with signed hash" $([ "$(mlast 'payu.*postservice' query.form)" = 2 ] && [ "$(mlast 'payu' body | grep -o 'command=[a-z_]*')" = command=cancel_refund_transaction ] && mlast 'payu' body | grep -q "hash=$RH" && echo 0 || echo 1) "$(code "$R") $(mlast payu body)"

# ═════════ CCAVENUE ═════════
setk '{"payment.active_gateway":"ccavenue"}' >/dev/null
mkorder; OIDC=$OID; R=$(pcreate $OIDC); check "32 ccavenue unconfigured → 503" $([ "$(code "$R")" = 503 ] && echo 0 || echo 1) "$(code "$R")"
setk '{"payment.ccavenue_merchant_id":"12345","payment.ccavenue_access_code":"AVXX00ACCESS","payment.ccavenue_working_key":"0123456789abcdef0123456789abcdef","payment.ccavenue_env":"test"}' >/dev/null
R=$(pcreate $OIDC); CC="$(body "$R")"
check "33 ccavenue create-order → redirect mode + encRequest + access_code" $([ "$(echo "$CC" | json mode)" = redirect ] && [ -n "$(echo "$CC" | json checkoutData.encRequest)" ] && [ "$(echo "$CC" | json checkoutData.access_code)" = AVXX00ACCESS ] && echo 0 || echo 1) "$(code "$R") $CC"
PLAIN=$(node_ccav dec 0123456789abcdef0123456789abcdef "$(echo "$CC" | json checkoutData.encRequest)" 2>&1)
check "34 encRequest decrypts (AES-128-CBC, node:crypto) with merchant_id/order_id/amount/redirect_url" $(echo "$PLAIN" | grep -q "merchant_id=12345" && echo "$PLAIN" | grep -q "order_id=" && echo "$PLAIN" | grep -q "amount=" && echo "$PLAIN" | grep -q "redirect_url=" && echo 0 || echo 1) "$PLAIN"
CORD=$(echo "$PLAIN" | tr '&' '\n' | grep '^order_id=' | cut -d= -f2); CAMT=$(echo "$PLAIN" | tr '&' '\n' | grep '^amount=' | cut -d= -f2)
ER=$(node_ccav enc 0123456789abcdef0123456789abcdef "order_id=$CORD&tracking_id=CCA$SUF&order_status=Failure&amount=$CAMT&payment_mode=Credit Card&failure_message=declined")
O=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -X POST "$API/payments/return?gateway=ccavenue" -d "encResp=$ER"); check "35 ccavenue return Failure → failure redirect, not paid" $(echo "$O" | grep -q "payment=failed" && [ "$(pstat $OIDC)" != PAID ] && echo 0 || echo 1) "$O"
O=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -X POST "$API/payments/return?gateway=ccavenue" -d "encResp=deadbeefnothex"); check "36 ccavenue return garbage ciphertext → failure redirect (no 500)" $(echo "$O" | grep -q "^30[0-9] .*payment=failed" && echo 0 || echo 1) "$O"
ER=$(node_ccav enc 0123456789abcdef0123456789abcdef "order_id=$CORD&tracking_id=CCA$SUF&order_status=Success&amount=$CAMT&payment_mode=UPI")
O=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -X POST "$API/payments/return?gateway=ccavenue" -d "encResp=$ER"); check "37 ccavenue return Success → order PAID + success redirect" $(echo "$O" | grep -q "/checkout/success/" && [ "$(pstat $OIDC)" = PAID ] && echo 0 || echo 1) "$O $(pstat $OIDC)"
R=$(req -X POST $API/admin/payments/$OIDC/refund -H "$A" -H "$H" -d '{"amount":1,"reason":"ccavenue manual"}')
check "38 ccavenue refund → no API call, MANUAL_REFUND_REQUIRED audit event, status pending" $([ "$(code "$R")" = 201 ] && [ "$(sql "select count(*) from \"SecurityAuditLog\" where event='MANUAL_REFUND_REQUIRED'")" -ge 1 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
mkorder; OIDC2=$OID; CC2=$(body "$(pcreate $OIDC2)"); P2=$(node_ccav dec 0123456789abcdef0123456789abcdef "$(echo "$CC2" | json checkoutData.encRequest)"); CORD2=$(echo "$P2" | tr '&' '\n' | grep '^order_id=' | cut -d= -f2); CAMT2=$(echo "$P2" | tr '&' '\n' | grep '^amount=' | cut -d= -f2)
ER2=$(node_ccav enc 0123456789abcdef0123456789abcdef "order_id=$CORD2&tracking_id=CCB$SUF&order_status=Success&amount=$CAMT2&payment_mode=UPI")
R=$(req -X POST $API/payments/webhook -d "encResp=$ER2"); check "39 ccavenue webhook (encrypted body) → order PAID" $([ "$(code "$R")" = 200 ] && [ "$(pstat $OIDC2)" = PAID ] && echo 0 || echo 1) "$(code "$R") $(pstat $OIDC2)"
R=$(req -X POST $API/payments/webhook -d "encResp=00ff"); check "40 ccavenue webhook garbage → 401/400, never 500" $([ "$(code "$R")" = 401 -o "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"

# ═════════ Razorpay unchanged + cross-gateway refund ═════════
R=$(req -X POST $API/payments/webhook -H "$H" -H "x-razorpay-signature: abc" -d '{"event":"payment.captured"}'); check "41 razorpay webhook header still routed + signature enforced (401/503, not 500)" $([ "$(code "$R")" = 401 -o "$(code "$R")" = 503 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req -X POST $API/payments/webhook -H "$H" -d '{"hello":1}'); check "42 unroutable webhook → 400/401" $([ "$(code "$R")" = 400 -o "$(code "$R")" = 401 ] && echo 0 || echo 1) "$(code "$R")"
setk '{"payment.active_gateway":"razorpay"}' >/dev/null; mreset
R=$(req -X POST $API/admin/payments/$OIDP2/refund -H "$A" -H "$H" -d '{"amount":1,"reason":"after switch"}')
check "43 refund after switching gateway still uses the ORIGINAL gateway (PayU)" $([ "$(mcount 'payu')" -ge 1 ] && [ "$(mcount 'cashfree')" = 0 ] && echo 0 || echo 1) "$(code "$R") payu=$(mcount payu)"

# ═════════ SMS ═════════
R=$(setk '{"sms.active_provider":"pigeon"}'); check "44 invalid sms.active_provider → 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
setk '{"admin.alert_phone":"9876500001","sms.active_provider":"msg91"}' >/dev/null
R=$(req -X POST $API/admin/sms/test -H "$A" -H "$H" -d '{}'); check "45 msg91 unconfigured test → not ok (skipped/error), no HTTP call" $([ "$(body "$R" | json ok)" != True ] && [ "$(mcount msg91)" = 0 ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"
setk '{"sms.msg91_auth_key":"MSG91_AUTHKEY_test_123456","sms.msg91_sender_id":"NUTRPC","sms.msg91_otp_template_id":"otp_tpl_1","sms.msg91_tpl_order_confirmed":"flow_conf_1","sms.msg91_tpl_order_shipped":"flow_ship_1"}' >/dev/null
mreset; R=$(req -X POST $API/admin/sms/test -H "$A" -H "$H" -d '{"kind":"otp"}')
check "46 msg91 sendOtp → POST control.msg91.com/api/v5/otp {template_id, mobile 91…, otp}; authkey header" $([ "$(mlast msg91.*/otp json.template_id)" = otp_tpl_1 ] && [[ "$(mlast msg91.*/otp json.mobile)" == 91* ]] && [ -n "$(mlast msg91.*/otp json.otp)" ] && [ "$(mlast msg91.*/otp headers.authkey)" = MSG91_AUTHKEY_test_123456 ] && echo 0 || echo 1) "$(code "$R") $(body "$R") $(mlog | head -c 400)"
check "47 sms secrets encrypted at rest" $([ "$(sql "select value from \"Settings\" where key='sms.msg91_auth_key'")" != MSG91_AUTHKEY_test_123456 ] && echo 0 || echo 1)
# order event SMS on payment (CONFIRMED) – via PayU paid earlier flow replaced by cashfree
setk '{"payment.active_gateway":"cashfree"}' >/dev/null; mreset; curl -s "$MOCK/__set?paid=1" >/dev/null
mkorder; OIDE=$OID; R=$(pcreate $OIDE); CFE=$(body "$R" | json gatewayOrderId); req -X POST $API/payments/verify-gateway -H "$C" -H "$H" -d "{\"orderId\":\"$OIDE\",\"gatewayOrderId\":\"$CFE\"}" >/dev/null; sleep 2
check "48 order confirmed → MSG91 flow SMS (flow_id from settings, VAR1…)" $([ "$(mlast msg91.*/flow json.flow_id)" = flow_conf_1 ] && [ -n "$(mlast msg91.*/flow json.VAR1)" ] && echo 0 || echo 1) "$(mlog | head -c 500)"
N1=$(mcount 'msg91.*/flow'); req -X POST $API/payments/verify-gateway -H "$C" -H "$H" -d "{\"orderId\":\"$OIDE\",\"gatewayOrderId\":\"$CFE\"}" >/dev/null; sleep 1
check "49 order SMS sent once only (dedup)" $([ "$(mcount 'msg91.*/flow')" = "$N1" ] && echo 0 || echo 1) "$N1 → $(mcount 'msg91.*/flow')"
setk '{"sms.active_provider":"fast2sms","sms.fast2sms_api_key":"F2S_APIKEY_test_123456","sms.fast2sms_sender_id":"NUTRPC"}' >/dev/null; mreset
R=$(req -X POST $API/admin/sms/test -H "$A" -H "$H" -d '{"kind":"otp"}')
check "50 fast2sms sendOtp → GET bulkV2 route=otp, variables_values, numbers (10 digits), authorization" $([ "$(mlast fast2sms query.route)" = otp ] && [ -n "$(mlast fast2sms query.variables_values)" ] && [ "$(mlast fast2sms query.numbers)" = 9876500001 ] && [ "$(mlast fast2sms query.authorization)" = F2S_APIKEY_test_123456 ] && echo 0 || echo 1) "$(code "$R") $(body "$R") $(mlog | head -c 300)"
setk '{"sms.active_provider":"twilio","sms.twilio_account_sid":"ACtest00000000000000000000000000","sms.twilio_auth_token":"twilio_token_test_1234","sms.twilio_phone_number":"+15551230000"}' >/dev/null; mreset
R=$(req -X POST $API/admin/sms/test -H "$A" -H "$H" -d '{"kind":"otp"}')
EXPA="Basic $(printf 'ACtest00000000000000000000000000:twilio_token_test_1234' | base64 -w0)"
check "51 twilio sendOtp → POST /2010-04-01/Accounts/{sid}/Messages.json form (Body/From/To), Basic auth" $([ "$(mlast twilio 'headers.authorization')" = "$EXPA" ] && mlast twilio body | grep -q "From=%2B15551230000" && mlast twilio body | grep -q "To=%2B919876500001" && mlast twilio path | grep -q "Messages.json" && echo 0 || echo 1) "$(code "$R") $(mlog | head -c 300)"
mreset; setk '{"payment.active_gateway":"cashfree"}' >/dev/null; mkorder; R=$(pcreate $OID); RR=$(body "$R" | json gatewayOrderId); req -X POST $API/payments/verify-gateway -H "$C" -H "$H" -d "{\"orderId\":\"$OID\",\"gatewayOrderId\":\"$RR\"}" >/dev/null; sleep 1
check "52 twilio never used for transactional order SMS" $([ "$(mcount twilio)" = 0 ] && echo 0 || echo 1) "twilio calls: $(mcount twilio)"
# fallback to WhatsApp OTP
setk '{"sms.active_provider":"disabled","whatsapp.active_provider":"aisensy","whatsapp.aisensy_api_key":"AISENSY_KEY_test_123456"}' >/dev/null
sql "insert into \"WhatsAppTemplate\" (id,name,\"templateId\",language,category,\"bodyText\",\"paramCount\",\"isActive\",\"createdAt\",\"updatedAt\") values ('tpl_mg_otp','login_otp','login_otp','en','AUTHENTICATION','Your OTP is {{1}}',1,true,now(),now()) on conflict (name) do update set \"isActive\"=true" >/dev/null 2>&1
mreset; N0=$(sql "select count(*) from \"SecurityAuditLog\" where event='SMS_OTP_FALLBACK_WHATSAPP'")
R=$(req -X POST $API/admin/sms/test -H "$A" -H "$H" -d '{"kind":"otp"}'); sleep 1
check "53 SMS disabled → OTP falls back to WhatsApp, fallback logged to SecurityAuditLog" $([ "$(sql "select count(*) from \"SecurityAuditLog\" where event='SMS_OTP_FALLBACK_WHATSAPP'")" -gt "$N0" ] && [ "$(mcount aisensy)" -ge 1 ] && [ "$(mcount msg91)" = 0 ] && echo 0 || echo 1) "$(code "$R") $(body "$R") aisensy=$(mcount aisensy)"
setk '{"sms.active_provider":"msg91","sms.msg91_auth_key":""}' >/dev/null
check "54 empty secret write is 'unchanged' (key kept, not wiped)" $([ -n "$(sql "select value from \"Settings\" where key='sms.msg91_auth_key'")" ] && echo 0 || echo 1)

# ═════════ WHATSAPP ═════════
setk '{"whatsapp.active_provider":"aisensy","whatsapp.aisensy_login_otp_campaign":"otp_campaign_x"}' >/dev/null; mreset
R=$(req -X POST $API/admin/whatsapp/test-provider -H "$A" -H "$H" -d '{"templateName":"login_otp"}')
check "55 aisensy payload: campaignName mapped via aisensy_{template}_campaign, destination 91…, templateParams[], api key header" $([ "$(mlast aisensy json.campaignName)" = otp_campaign_x ] && [[ "$(mlast aisensy json.destination)" == 91* ]] && [ "$(mlast aisensy json.apiKey)" = AISENSY_KEY_test_123456 ] && [ "$(mlast aisensy json.templateParams)" != "" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200) :: $(mlast aisensy body)"
setk '{"whatsapp.aisensy_login_otp_campaign":""}' >/dev/null; mreset; req -X POST $API/admin/whatsapp/test-provider -H "$A" -H "$H" -d '{"templateName":"login_otp"}' >/dev/null
check "56 aisensy unmapped template → campaignName = template name" $([ "$(mlast aisensy json.campaignName)" = login_otp ] && echo 0 || echo 1) "$(mlast aisensy json.campaignName)"
R=$(setk '{"whatsapp.wati_endpoint":"https://evil.example.com/123"}'); check "57 wati endpoint must be *.wati.io (SSRF guard) → 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
setk '{"whatsapp.active_provider":"wati","whatsapp.wati_api_token":"WATI_TOKEN_test_123456","whatsapp.wati_endpoint":"https://live-mt-server.wati.io/10001"}' >/dev/null; mreset
R=$(req -X POST $API/admin/whatsapp/test-provider -H "$A" -H "$H" -d '{"templateName":"login_otp"}')
check "58 wati → POST {endpoint}/api/v1/sendTemplateMessage, Bearer token, template_name + parameters[]" $([ "$(mlast wati path)" = /10001/api/v1/sendTemplateMessage ] && [ "$(mlast wati headers.authorization)" = "Bearer WATI_TOKEN_test_123456" ] && [ "$(mlast wati json.template_name)" = login_otp ] && [ "$(mlast wati json.parameters)" != "" ] && echo 0 || echo 1) "$(code "$R") $(mlog | head -c 400)"
setk '{"whatsapp.active_provider":"interakt","whatsapp.interakt_api_key":"INTERAKT_KEY_test_123456"}' >/dev/null; mreset
R=$(req -X POST $API/admin/whatsapp/test-provider -H "$A" -H "$H" -d '{"templateName":"login_otp"}')
check "59 interakt → POST /v1/public/message/ Basic base64(key:) auth, type Template, template.name, bodyValues[]" $([ "$(mlast interakt headers.authorization)" = "Basic $(printf 'INTERAKT_KEY_test_123456:' | base64 -w0)" ] && [ "$(mlast interakt json.phoneNumber | wc -c)" -ge 10 ] && [ -n "$(mlast interakt json.template.bodyValues)" ] && [ "$(mlast interakt json.type)" = Template ] && [ "$(mlast interakt json.template.name)" = login_otp ] && echo 0 || echo 1) "$(code "$R") $(mlog | head -c 400)"
check "60 whatsapp secrets encrypted at rest + masked in GET" $([ "$(sql "select value from \"Settings\" where key='whatsapp.aisensy_api_key'")" != AISENSY_KEY_test_123456 ] && ! curl -s $API/admin/settings -H "$A" | grep -q "AISENSY_KEY_test_123456" && echo 0 || echo 1)
check "61 CRITICAL security alerts fall back to Meta direct (sendCritical wired in SecurityAuditService)" $(grep -q "sendCritical" apps/api/src/common/security/security-audit.service.ts && grep -q "providers.get(\"meta\")" apps/api/src/modules/whatsapp/whatsapp.service.ts && echo 0 || echo 1)
R=$(req -X GET $API/admin/providers/status -H "$A"); check "62 provider status endpoint lists active + configured per category" $([ "$(body "$R" | json whatsapp.active)" = interakt ] && [ -n "$(body "$R" | json payment.providers)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
check "63 no payment/SMS SDK packages added (direct HTTPS; CCAvenue via node:crypto)" $(grep -qE '"(cashfree-pg|msg91|twilio|ccavenue)' apps/api/package.json && echo 1 || echo 0)

# ═════════ ADMIN UI (Playwright) ═════════
UI=$(AD=$AD node - <<'JS' 2>&1
const { chromium } = require('playwright');
(async () => {
  const AD = process.env.AD, out = {}; const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1400, height: 1200 } });
  await p.goto(AD + '/login', { waitUntil: 'domcontentloaded' });
  await p.fill('input[name=email]', 'admin@nutropact.com'); await p.fill('input[name=password]', 'Admin@123456'); await p.click('button[type=submit]');
  await p.waitForURL(/dashboard/, { timeout: 20000 }).catch(() => {});
  await p.goto(AD + '/integrations', { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#prov-payment', { timeout: 20000 }).catch(() => {});
  out.sections = await p.locator('#prov-payment, #prov-sms, #prov-whatsapp').count();
  const sec = (id) => p.locator(`section[aria-labelledby=prov-${id}]`);
  const radio = async (id, label) => sec(id).getByRole('radio', { name: new RegExp('^' + label) }).check();
  // Payments
  await radio('payment', 'Cashfree'); out.cfApp = await sec('payment').getByLabel('App ID').count(); out.cfNoPayu = await sec('payment').getByLabel('Merchant Salt').count();
  await radio('payment', 'PayU'); out.payuSalt = await sec('payment').getByLabel('Merchant Salt').count(); out.payuNoCf = await sec('payment').getByLabel('App ID').count();
  await radio('payment', 'CCAvenue'); out.ccWarn = await sec('payment').getByText(/does not support API refunds/).count(); out.ccKey = await sec('payment').getByLabel('Working Key').count();
  out.saveTest = await sec('payment').getByRole('button', { name: 'Save & Test' }).count();
  // SMS
  await radio('sms', 'MSG91'); out.msgAuth = await sec('sms').getByLabel('Auth Key').count(); out.dlt = await sec('sms').getByText(/DLT registration/).count();
  await radio('sms', 'Twilio'); out.twSid = await sec('sms').getByLabel('Account SID').count(); out.twWarn = await sec('sms').getByText(/does not support DLT/).count(); out.twNoMsg = await sec('sms').getByLabel('Auth Key').count();
  out.testSms = await sec('sms').getByRole('button', { name: 'Test SMS' }).count();
  // WhatsApp
  await radio('whatsapp', 'Meta'); out.metaNoLink = await sec('whatsapp').getByRole('link', { name: /aisensy\.com/ }).count();
  await radio('whatsapp', 'AiSensy'); out.aisLink = await sec('whatsapp').getByRole('link', { name: /aisensy\.com \(free, no Meta verification needed\)/ }).count(); out.aisKey = await sec('whatsapp').getByLabel('API Key').count();
  await radio('whatsapp', 'Wati'); out.watiLink = await sec('whatsapp').getByRole('link', { name: /wati\.io \(14-day/ }).count(); out.watiEp = await sec('whatsapp').getByLabel('Endpoint').count();
  await radio('whatsapp', 'Interakt'); out.ikLink = await sec('whatsapp').getByRole('link', { name: /interakt\.ai \(1000 free/ }).count();
  out.testWa = await sec('whatsapp').getByRole('button', { name: 'Test WhatsApp' }).count();
  // switching the ACTIVE provider asks for confirmation
  await radio('payment', 'PayU'); await sec('payment').getByRole('button', { name: 'Save', exact: true }).click(); await p.waitForTimeout(300);
  out.confirm = await p.getByRole('dialog').count();
  // secrets are never rendered as plaintext
  out.leak = (await p.content()).includes('cf_secret_test_abcdef123456') ? 1 : 0;
  console.log(JSON.stringify(out)); await b.close();
})().catch((e) => { console.log(JSON.stringify({ error: String(e).slice(0, 300) })); process.exit(1); });
JS
)
u() { echo "$UI" | tail -1 | json "$1"; }
check "64 UI: Integrations page has Payments, SMS, WhatsApp sections" $([ "$(u sections)" = 3 ] && echo 0 || echo 1) "$UI"
check "65 UI: Payments radio → Cashfree shows App ID only; PayU shows Merchant Salt only" $([ "$(u cfApp)" -ge 1 ] && [ "$(u cfNoPayu)" = 0 ] && [ "$(u payuSalt)" -ge 1 ] && [ "$(u payuNoCf)" = 0 ] && echo 0 || echo 1) "$UI"
check "66 UI: CCAvenue shows manual-refund warning + Working Key; Save & Test button" $([ "$(u ccWarn)" -ge 1 ] && [ "$(u ccKey)" -ge 1 ] && [ "$(u saveTest)" -ge 1 ] && echo 0 || echo 1) "$UI"
check "67 UI: SMS MSG91 shows Auth Key + DLT note; Twilio swaps fields + TRAI/DLT warning; Test SMS button" $([ "$(u msgAuth)" -ge 1 ] && [ "$(u dlt)" -ge 1 ] && [ "$(u twSid)" -ge 1 ] && [ "$(u twWarn)" -ge 1 ] && [ "$(u twNoMsg)" = 0 ] && [ "$(u testSms)" -ge 1 ] && echo 0 || echo 1) "$UI"
check "68 UI: WhatsApp Meta has no BSP link; AiSensy/Wati/Interakt show their getting-started links" $([ "$(u metaNoLink)" = 0 ] && [ "$(u aisLink)" -ge 1 ] && [ "$(u watiLink)" -ge 1 ] && [ "$(u ikLink)" -ge 1 ] && echo 0 || echo 1) "$UI"
check "69 UI: WhatsApp fields change per provider (AiSensy API Key, Wati Endpoint); Test WhatsApp button" $([ "$(u aisKey)" -ge 1 ] && [ "$(u watiEp)" -ge 1 ] && [ "$(u testWa)" -ge 1 ] && echo 0 || echo 1) "$UI"
check "70 UI: switching the active provider opens a ConfirmDialog; no secret plaintext in the page" $([ "$(u confirm)" -ge 1 ] && [ "$(u leak)" = 0 ] && echo 0 || echo 1) "$UI"

# restore defaults so later suites see a clean state
setk '{"payment.active_gateway":"razorpay","sms.active_provider":"msg91","whatsapp.active_provider":"meta"}' >/dev/null
echo "Passed: $PASS  Failed: $FAIL"; [ "$FAIL" = 0 ]
