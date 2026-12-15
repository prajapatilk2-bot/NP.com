#!/usr/bin/env bash
# Partial COD (token payment) through the ACTIVE gateway: Razorpay / Cashfree / PayU / CCAvenue. Provider calls go to a local MOCK server
# (:4598) via the test-only PROVIDER_MOCK_BASE_URL. The Razorpay token path is exercised with locally-computed signatures (its order
# creation needs the real Razorpay API, so the binding is seeded in Redis the way create-token-order would).
# Requires: API on :3001 started with PROVIDER_MOCK_BASE_URL=http://127.0.0.1:4598 (ci-test-all.sh does this), psql, redis-cli, node, python3.
API=${API:-http://localhost:3001/api/v1}; MOCK=http://127.0.0.1:4598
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
cd "$(dirname "$0")/.."
DBURL=${DATABASE_URL:-$(grep -m1 '^DATABASE_URL=' .env 2>/dev/null | cut -d= -f2- | tr -d '"')}
sql() { psql "$DBURL" -tA -c "$1" 2>&1; }
SUF=$(date +%s)
D=$(mktemp -d); trap 'kill $MOCKPID 2>/dev/null; rm -rf $D' EXIT
sql "delete from \"Settings\" where key like 'payment.cashfree_%' or key like 'payment.payu_%' or key like 'payment.ccavenue_%' or key='payment.active_gateway' or key like 'payment.razorpay_%'" >/dev/null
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


sha512() { python3 -c "import sys,hashlib;print(hashlib.sha512(sys.argv[1].encode()).hexdigest())" "$1"; }
hmac64() { python3 -c "import sys,hmac,hashlib,base64;print(base64.b64encode(hmac.new(sys.argv[1].encode(),sys.stdin.buffer.read(),hashlib.sha256).digest()).decode())" "$1"; }
hmachex() { python3 -c "import sys,hmac,hashlib;print(hmac.new(sys.argv[1].encode(),sys.stdin.buffer.read(),hashlib.sha256).hexdigest())" "$1"; }
enc() { python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$1"; }
node_ccav() { node -e "const c=require('node:crypto');const k=c.createHash('md5').update(process.argv[2]).digest();const iv=Buffer.from([...Array(16).keys()]);
if(process.argv[1]==='enc'){const x=c.createCipheriv('aes-128-cbc',k,iv);console.log(x.update(process.argv[3],'utf8','hex')+x.final('hex'))}else{const x=c.createDecipheriv('aes-128-cbc',k,iv);console.log(x.update(process.argv[3],'hex','utf8')+x.final('utf8'))}" "$@"; }
export NODE_PATH="$(npm root -g 2>/dev/null):/usr/lib/node_modules${NODE_PATH:+:$NODE_PATH}"

# ─────────────── Partial COD helpers ───────────────
CUST=$(sql "select id from \"Customer\" where email='$EMAIL'")
R=$(req -X PATCH $API/admin/shipping/settings -H "$A" -H "$H" -d '{"partial_cod_enabled":true,"partial_cod_type":"fixed","partial_cod_fixed_amount":99}')
check "0b partial COD configured (fixed ₹99 token)" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
mkcart() { # fresh cart for the customer → CART_ID, TOTAL (customer cart is consumed by every order)
  sql "delete from \"CartItem\" where \"cartId\" in (select id from \"Cart\" where \"customerId\"='$CUST')" >/dev/null
  local r; r=$(req -X POST $API/cart/items -H "$H" -H "$C" -d "{\"variantId\":\"$VARIANT\",\"quantity\":1}"); CART_ID=$(body "$r" | json id); TOTAL=$(body "$r" | json total)
}
tokorder() { mkcart; TREF="ref$RANDOM$RANDOM"; TR=$(req -X POST $API/payments/create-token-order -H "$C" -H "$H" -d "{\"orderId\":\"$TREF\",\"amount\":99,\"cartId\":\"$CART_ID\"}"); TB=$(body "$TR"); TOID=$(echo "$TB" | json gatewayOrderId); }
placepc() { # tokenOrderId [extra json] → POST /orders as PARTIAL_COD
  PR=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"billingAddress\":$ADDR,\"paymentMethod\":\"PARTIAL_COD\",\"tokenAmount\":99,\"tokenOrderId\":\"$1\"${2:+,$2}}"); PBODY=$(body "$PR"); PNUM=$(echo "$PBODY" | json orderNumber); PID=$(echo "$PBODY" | json orderId)
}
ostat() { sql "select status||'|'||\"paymentStatus\"||'|'||\"paymentMethod\" from \"Order\" where id='$1'"; }
emptycart() { redis-cli --scan --pattern "rl:*" | xargs -r redis-cli del >/dev/null 2>&1; }

# ═════════ Razorpay unconfigured → 503 ═════════
setk '{"payment.active_gateway":"razorpay"}' >/dev/null
tokorder; check "1 razorpay selected but unconfigured → create-token-order 503 'Payment not configured'" $([ "$(code "$TR")" = 503 ] && echo "$TB" | grep -q "Payment not configured" && echo 0 || echo 1) "$(code "$TR") $TB"

# ═════════ CASHFREE (sdk) ═════════
setk '{"payment.active_gateway":"cashfree","payment.cashfree_app_id":"CF_APP_PC_1234","payment.cashfree_secret_key":"cf_secret_pc_abcdef123456","payment.cashfree_webhook_secret":"cf_whsec_pc_987654","payment.cashfree_env":"sandbox"}' >/dev/null
mreset; tokorder
check "2 cashfree token order → gateway cashfree, sdk mode, payment_session_id, amount 9900 paise, token 99" $([ "$(code "$TR")" = 200 ] && [ "$(echo "$TB" | json gateway)" = cashfree ] && [ "$(echo "$TB" | json mode)" = sdk ] && [ "$(echo "$TB" | json checkoutData.paymentSessionId)" = "session_mock_$TOID" ] && [ "$(echo "$TB" | json amount)" = 9900 ] && [ "$(echo "$TB" | json tokenAmount)" = 99 ] && echo 0 || echo 1) "$(code "$TR") $TB"
check "3 token reference is '<ref>_token' (gateway order id suffix)" $([[ "$TOID" == *_token ]] && echo 0 || echo 1) "$TOID"
check "4 cashfree was called with the TOKEN amount in rupees (99), not the order total" $([ "$(mlast 'cashfree.*/pg/orders$' json.order_amount)" = 99 -o "$(mlast 'cashfree.*/pg/orders$' json.order_amount)" = 99.0 ] && [ "$(mlast 'cashfree.*/pg/orders$' json.order_id)" = "$TOID" ] && echo 0 || echo 1) "$(mlast 'cashfree.*/pg/orders$' body)"
REM=$(echo "$TB" | json remainingAmount); check "5 COD balance = total − token (math)" $(python3 -c "print(0 if abs(float('$REM')-(float('$TOTAL')-99))<0.01 else 1)") "rem=$REM total=$TOTAL"
R=$(req -X POST $API/payments/create-token-order -H "$C" -H "$H" -d "{\"orderId\":\"x$RANDOM\",\"amount\":50,\"cartId\":\"$CART_ID\"}"); check "6 client-supplied token amount that differs from the server's → 409 TOKEN_MISMATCH" $([ "$(code "$R")" = 409 ] && echo 0 || echo 1) "$(code "$R")"
curl -s "$MOCK/__set?paid=0" >/dev/null
placepc "$TOID"; check "7 order submitted before the token is paid → 409 TOKEN_NOT_PAID, no order created" $([ "$(code "$PR")" = 409 ] && [ -z "$PNUM" ] && echo 0 || echo 1) "$(code "$PR") $PBODY"
R=$(req -X POST $API/payments/verify-token -H "$H" -d "{\"tokenOrderId\":\"$TOID\"}"); check "8 verify-token while unpaid → paid:false" $([ "$(body "$R" | json paid)" = False ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"
# webhook path on a SECOND token order (gateway still says unpaid → proves the webhook alone recorded it)
tokorder; TOID2=$TOID; CART2=$CART_ID
WB="{\"type\":\"PAYMENT_SUCCESS_WEBHOOK\",\"data\":{\"order\":{\"order_id\":\"$TOID2\",\"order_amount\":99},\"payment\":{\"cf_payment_id\":6$SUF,\"payment_group\":\"upi\",\"payment_amount\":99}}}"
R=$(req -X POST $API/payments/webhook -H "$H" -H "x-webhook-signature: bm90LXRoZS1yaWdodC1zaWc=" -d "$WB"); check "9 token webhook with a bad Cashfree signature → 401, token stays unpaid" $([ "$(code "$R")" = 401 ] && [ "$(req -X POST $API/payments/verify-token -H "$H" -d "{\"tokenOrderId\":\"$TOID2\"}" | head -1 | json paid)" = False ] && echo 0 || echo 1) "$(code "$R")"
WBX="{\"type\":\"PAYMENT_SUCCESS_WEBHOOK\",\"data\":{\"order\":{\"order_id\":\"$TOID2\"},\"payment\":{\"cf_payment_id\":7$SUF,\"payment_amount\":1.00}}}"
req -X POST $API/payments/webhook -H "$H" -H "x-webhook-signature: $(printf '%s' "$WBX" | hmac64 cf_whsec_pc_987654)" -d "$WBX" >/dev/null
check "10 token webhook with the wrong amount is NOT accepted" $([ "$(req -X POST $API/payments/verify-token -H "$H" -d "{\"tokenOrderId\":\"$TOID2\"}" | head -1 | json paid)" = False ] && echo 0 || echo 1)
R=$(req -X POST $API/payments/webhook -H "$H" -H "x-webhook-signature: $(printf '%s' "$WB" | hmac64 cf_whsec_pc_987654)" -d "$WB")
check "11 token webhook, valid Cashfree signature → token marked paid (no gateway query needed)" $([ "$(code "$R")" = 200 ] && [ "$(req -X POST $API/payments/verify-token -H "$H" -d "{\"tokenOrderId\":\"$TOID2\"}" | head -1 | json paid)" = True ] && echo 0 || echo 1) "$(code "$R")"
placepc "$TOID2"; N2=$PNUM
check "12 order created after the webhook: CONFIRMED + PARTIAL_COD_TOKEN_PAID (NOT PAID) + PARTIAL_COD" $([ "$(code "$PR")" -lt 300 ] && [ "$(ostat "$PID")" = "CONFIRMED|PARTIAL_COD_TOKEN_PAID|PARTIAL_COD" ] && echo 0 || echo 1) "$(code "$PR") $(ostat "$PID") $PBODY"
check "13 payment row: provider CASHFREE, CAPTURED, amount = token (99), provider ids from the gateway" $([ "$(sql "select provider||'|'||status||'|'||amount||'|'||\"providerOrderId\" from \"Payment\" where \"orderId\"='$PID'")" = "CASHFREE|CAPTURED|99.00|$TOID2" ] && echo 0 || echo 1) "$(sql "select provider,status,amount,\"providerOrderId\" from \"Payment\" where \"orderId\"='$PID'")"
check "14 PartialCodPayment: remaining = order total − token; status PAID" $([ "$(sql "select (abs(p.\"remainingAmount\" - (o.\"totalAmount\" - 99)) < 0.01)::text||'|'||p.status from \"PartialCodPayment\" p join \"Order\" o on o.id=p.\"orderId\" where p.\"orderId\"='$PID'")" = "true|PAID" ] && echo 0 || echo 1) "$(sql "select \"tokenAmount\",\"remainingAmount\",status from \"PartialCodPayment\" where \"orderId\"='$PID'")"
placepc "$TOID2"; check "15 the same token cannot be used for a second order" $([ "$(code "$PR")" -ge 400 ] && echo 0 || echo 1) "$(code "$PR")"
# SDK verify path (browser says done → server asks Cashfree)
tokorder; curl -s "$MOCK/__set?paid=1" >/dev/null
R=$(req -X POST $API/payments/verify-token -H "$H" -d "{\"tokenOrderId\":\"$TOID\"}"); check "16 cashfree verify-token → server queries Cashfree (order PAID) → paid:true" $([ "$(body "$R" | json paid)" = True ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"
placepc "$TOID"; check "17 order accepted with the Cashfree-verified token" $([ "$(code "$PR")" -lt 300 ] && [ "$(ostat "$PID")" = "CONFIRMED|PARTIAL_COD_TOKEN_PAID|PARTIAL_COD" ] && echo 0 || echo 1) "$(code "$PR") $PBODY"
# a token for one cart can't be used on another customer's cart
tokorder; TOID3=$TOID; curl -s "$MOCK/__set?paid=1" >/dev/null; req -X POST $API/payments/verify-token -H "$H" -d "{\"tokenOrderId\":\"$TOID3\"}" >/dev/null
R=$(req -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Other\",\"lastName\":\"User\",\"email\":\"o$EMAIL\",\"phone\":\"9$(date +%s | tail -c 10)\",\"password\":\"Test@123456\",\"marketingConsent\":false,\"whatsappConsent\":false}"); C2="Authorization: Bearer $(body "$R" | json accessToken)"
req -X POST $API/cart/items -H "$H" -H "$C2" -d "{\"variantId\":\"$VARIANT\",\"quantity\":1}" >/dev/null
R=$(req -X POST $API/orders -H "$C2" -H "$H" -d "{\"shippingAddress\":$ADDR,\"billingAddress\":$ADDR,\"paymentMethod\":\"PARTIAL_COD\",\"tokenAmount\":99,\"tokenOrderId\":\"$TOID3\"}")
check "18 a paid token cannot be used by a different customer/cart → 400 TOKEN_NOT_BOUND" $([ "$(code "$R")" = 400 ] && body "$R" | grep -q TOKEN_NOT_BOUND && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
# full (non-partial) payment through the same gateway still works
mkorder; R=$(pcreate $OID); GO=$(body "$R" | json gatewayOrderId); curl -s "$MOCK/__set?paid=1" >/dev/null
R2=$(req -X POST $API/payments/verify-gateway -H "$C" -H "$H" -d "{\"orderId\":\"$OID\",\"gatewayOrderId\":\"$GO\"}")
check "19 full payment via Cashfree unaffected: create-order + verify-gateway → order PAID (paymentStatus PAID)" $([ "$(code "$R2")" = 200 ] && [ "$(sql "select \"paymentStatus\" from \"Order\" where id='$OID'")" = PAID ] && echo 0 || echo 1) "$(code "$R2") $(sql "select \"paymentStatus\" from \"Order\" where id='$OID'")"

# ═════════ PAYU (redirect) ═════════
setk '{"payment.active_gateway":"payu","payment.payu_merchant_key":"PAYUKEYPC","payment.payu_merchant_salt":"PAYUSALT_pc_secret_1","payment.payu_env":"test"}' >/dev/null
tokorder; P="$TB"; TX=$(echo "$P" | json checkoutData.txnid)
check "20 payu token order → redirect mode, test.payu.in/_payment, signed form, txnid '<ref>_token' (≤25 chars), amount 99.00" $([ "$(echo "$P" | json mode)" = redirect ] && [ "$(echo "$P" | json paymentUrl)" = https://test.payu.in/_payment ] && [ "$TX" = "$TOID" ] && [[ "$TX" == *_token ]] && [ "${#TX}" -le 25 ] && [ "$(echo "$P" | json checkoutData.amount)" = 99.00 ] && [ -n "$(echo "$P" | json checkoutData.hash)" ] && echo 0 || echo 1) "$P"
PI=$(echo "$P" | json checkoutData.productinfo); FN=$(echo "$P" | json checkoutData.firstname); PE=$(echo "$P" | json checkoutData.email)
retf() { local h; h=$(sha512 "PAYUSALT_pc_secret_1|$1|||||||||||$PE|$FN|$PI|99.00|$TX|PAYUKEYPC"); echo "mihpayid=8$SUF&mode=UPI&status=$1&key=PAYUKEYPC&txnid=$TX&amount=99.00&productinfo=$(enc "$PI")&firstname=$(enc "$FN")&email=$(enc "$PE")&hash=$2$h"; }
O=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -X POST "$API/payments/return?gateway=payu" -d "$(retf success x)"); check "21 payu return with a tampered hash → back to checkout with ?payment=failed&token=1, token not paid" $(echo "$O" | grep -q "payment=failed&token=1" && [ "$(req -X POST $API/payments/verify-token -H "$H" -d "{\"tokenOrderId\":\"$TOID\"}" | head -1 | json paid)" = False ] && echo 0 || echo 1) "$O"
O=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -X POST "$API/payments/return?gateway=payu" -d "$(retf success '')"); check "22 payu return, valid hash → redirect to /checkout?tokenOrder=…&tokenPaid=1" $(echo "$O" | grep -q "/checkout?tokenOrder=$TOID&tokenPaid=1" && echo 0 || echo 1) "$O"
R=$(req -X POST $API/payments/verify-token -H "$H" -d "{\"tokenOrderId\":\"$TOID\"}"); check "23 verify-token after the return → paid:true, tokenAmount 99" $([ "$(body "$R" | json paid)" = True ] && [ "$(body "$R" | json tokenAmount)" = 99 ] && echo 0 || echo 1) "$(body "$R")"
placepc "$TOID"; check "24 payu token → order CONFIRMED + PARTIAL_COD_TOKEN_PAID, payment provider PAYU / CAPTURED / 99" $([ "$(code "$PR")" -lt 300 ] && [ "$(ostat "$PID")" = "CONFIRMED|PARTIAL_COD_TOKEN_PAID|PARTIAL_COD" ] && [ "$(sql "select provider||'|'||status||'|'||amount from \"Payment\" where \"orderId\"='$PID'")" = "PAYU|CAPTURED|99.00" ] && echo 0 || echo 1) "$(code "$PR") $PBODY $(ostat "$PID")"
# PayU webhook (server-to-server) for a token
tokorder; P="$TB"; TX=$(echo "$P" | json checkoutData.txnid); PI=$(echo "$P" | json checkoutData.productinfo); FN=$(echo "$P" | json checkoutData.firstname); PE=$(echo "$P" | json checkoutData.email)
R=$(req -X POST $API/payments/webhook -d "$(retf success '')"); check "25 payu webhook (hash-verified form body) on a token → token paid" $([ "$(code "$R")" = 200 ] && [ "$(req -X POST $API/payments/verify-token -H "$H" -d "{\"tokenOrderId\":\"$TOID\"}" | head -1 | json paid)" = True ] && echo 0 || echo 1) "$(code "$R")"

# ═════════ CCAVENUE (redirect, AES) ═════════
WK=0123456789abcdef0123456789abcdef
setk "{\"payment.active_gateway\":\"ccavenue\",\"payment.ccavenue_merchant_id\":\"12345\",\"payment.ccavenue_access_code\":\"AVPC00ACCESS\",\"payment.ccavenue_working_key\":\"$WK\",\"payment.ccavenue_env\":\"test\"}" >/dev/null
tokorder; CC="$TB"; PLAIN=$(node_ccav dec $WK "$(echo "$CC" | json checkoutData.encRequest)" 2>&1); CORD=$(echo "$PLAIN" | tr '&' '\n' | grep '^order_id=' | cut -d= -f2)
check "26 ccavenue token order → redirect, encRequest decrypts to order_id '<ref>_token', amount 99.00" $([ "$(echo "$CC" | json mode)" = redirect ] && [ "$CORD" = "$TOID" ] && echo "$PLAIN" | grep -q "amount=99.00" && echo 0 || echo 1) "$PLAIN"
ER=$(node_ccav enc $WK "order_id=$TOID&tracking_id=CCPC$SUF&order_status=Success&amount=99.00&payment_mode=UPI")
O=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -X POST "$API/payments/return?gateway=ccavenue" -d "encResp=$ER"); check "27 ccavenue return Success → /checkout?tokenOrder=…&tokenPaid=1" $(echo "$O" | grep -q "/checkout?tokenOrder=$TOID&tokenPaid=1" && echo 0 || echo 1) "$O"
placepc "$TOID"; check "28 ccavenue token → order CONFIRMED + PARTIAL_COD_TOKEN_PAID, provider CCAVENUE" $([ "$(code "$PR")" -lt 300 ] && [ "$(ostat "$PID")" = "CONFIRMED|PARTIAL_COD_TOKEN_PAID|PARTIAL_COD" ] && [ "$(sql "select provider from \"Payment\" where \"orderId\"='$PID'")" = CCAVENUE ] && echo 0 || echo 1) "$(code "$PR") $PBODY"
tokorder; ER=$(node_ccav enc $WK "order_id=$TOID&tracking_id=CCX$SUF&order_status=Failure&amount=99.00&payment_mode=UPI&failure_message=declined")
O=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -X POST "$API/payments/return?gateway=ccavenue" -d "encResp=$ER"); check "29 ccavenue return Failure on a token → ?payment=failed&token=1; order API still rejects (TOKEN_NOT_PAID)" $(echo "$O" | grep -q "payment=failed&token=1" && placepc "$TOID" && [ "$(code "$PR")" = 409 ] && echo 0 || echo 1) "$O $(code "$PR")"

# ═════════ RAZORPAY (signature path; binding seeded as create-token-order would) ═════════
setk '{"payment.active_gateway":"razorpay","payment.razorpay_key_id":"rzp_test_pcKEY123","payment.razorpay_key_secret":"rzp_secret_pc_123456","payment.razorpay_webhook_secret":"rzp_whsec_pc_123456"}' >/dev/null
mkcart; RZO="order_pc$SUF"
redis-cli set "token-order:$RZO" "{\"cartId\":\"$CART_ID\",\"tokenAmount\":99,\"owner\":\"$CUST\",\"gateway\":\"razorpay\",\"pendingRef\":\"rzpref\"}" EX 3600 >/dev/null
placepc "$RZO"; check "30 razorpay token without payment id/signature → 400 (signature required)" $([ "$(code "$PR")" = 400 ] && echo 0 || echo 1) "$(code "$PR") $PBODY"
placepc "$RZO" "\"tokenPaymentId\":\"pay_pc$SUF\",\"tokenSignature\":\"deadbeef\""; check "31 razorpay token with a wrong signature → 400 INVALID_SIGNATURE" $([ "$(code "$PR")" = 400 ] && echo "$PBODY" | grep -q INVALID_SIGNATURE && echo 0 || echo 1) "$(code "$PR") $PBODY"
SIG=$(printf '%s' "$RZO|pay_pc$SUF" | hmachex rzp_secret_pc_123456)
placepc "$RZO" "\"tokenPaymentId\":\"pay_pc$SUF\",\"tokenSignature\":\"$SIG\""
check "32 razorpay token, valid signature → order CONFIRMED + PARTIAL_COD_TOKEN_PAID; payment provider RAZORPAY" $([ "$(code "$PR")" -lt 300 ] && [ "$(ostat "$PID")" = "CONFIRMED|PARTIAL_COD_TOKEN_PAID|PARTIAL_COD" ] && [ "$(sql "select provider||'|'||\"providerPaymentId\" from \"Payment\" where \"orderId\"='$PID'")" = "RAZORPAY|pay_pc$SUF" ] && echo 0 || echo 1) "$(code "$PR") $PBODY $(ostat "$PID")"
mkcart; RZO2="order_pd$SUF"; redis-cli set "token-order:$RZO2" "{\"cartId\":\"$CART_ID\",\"tokenAmount\":99,\"owner\":\"$CUST\",\"gateway\":\"razorpay\",\"pendingRef\":\"rzpref2\"}" EX 3600 >/dev/null
WBR="{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{\"id\":\"pay_pd$SUF\",\"order_id\":\"$RZO2\",\"amount\":9900,\"method\":\"upi\"}}}}"
R=$(req -X POST $API/payments/webhook -H "$H" -H "x-razorpay-signature: $(printf '%s' "$WBR" | hmachex rzp_whsec_pc_123456)" -d "$WBR")
check "33 razorpay webhook (valid signature) on a token order → token paid; verify-token true" $([ "$(code "$R")" = 200 ] && [ "$(req -X POST $API/payments/verify-token -H "$H" -d "{\"tokenOrderId\":\"$RZO2\"}" | head -1 | json paid)" = True ] && echo 0 || echo 1) "$(code "$R")"
R=$(req -X POST $API/payments/webhook -H "$H" -H "x-razorpay-signature: abc" -d "$WBR"); check "34 razorpay webhook with a bad signature → 401" $([ "$(code "$R")" = 401 ] && echo 0 || echo 1) "$(code "$R")"

# ═════════ No gateway-specific code in the partial-COD path ═════════
check "35 orders.service has no direct Razorpay service/SDK dependency (token goes through the active gateway)" $(! grep -qE "RazorpayService|this\.razorpay" apps/api/src/modules/orders/orders.service.ts && echo 0 || echo 1)
check "36 storefront checkout page/view/hook are gateway-agnostic (no Razorpay code)" $(! grep -qi razorpay apps/storefront/src/components/checkout/CheckoutView.tsx apps/storefront/src/app/checkout/page.tsx && echo 0 || echo 1)
check "37 storefront reads checkout mode from the API (sdk/redirect), partial COD uses the same launcher as full payment" $(grep -q "launchPayment" apps/storefront/src/hooks/usePayment.ts && [ "$(grep -c launchPayment apps/storefront/src/hooks/usePayment.ts)" -ge 3 ] && echo 0 || echo 1)

# leave no provider credentials behind (other suites expect an unconfigured Razorpay)
sql "delete from \"Settings\" where key like 'payment.cashfree_%' or key like 'payment.payu_%' or key like 'payment.ccavenue_%' or key='payment.active_gateway' or key like 'payment.razorpay_%'" >/dev/null
echo "Passed: $PASS  Failed: $FAIL"; [ "$FAIL" = 0 ]
