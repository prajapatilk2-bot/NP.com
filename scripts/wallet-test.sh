#!/usr/bin/env bash
# Phase 6 — NutroPact Cash (wallet). Real API + real Postgres/Redis; payment gateway calls go to a local Cashfree mock (:4598) via the
# test-only PROVIDER_MOCK_BASE_URL (ci-test-all.sh starts the API with it).
# "Done when": top up ₹500 → pay ₹300 of an order from the wallet + the rest online → cancel → refund returns to the wallet → ledger reconciles.
# Also: ledger invariants (DB CHECKs), concurrent double-spend, webhook retry never double-credits, refund idempotency, frozen wallets,
# role limits, cashback / referral / expiry / birthday jobs, dashboard + CSV. Every setting it touches is snapshotted and restored on exit.
API=${API:-http://localhost:3001/api/v1}; MOCK=http://127.0.0.1:4598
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
hmac64() { python3 -c "import sys,hmac,hashlib,base64;print(base64.b64encode(hmac.new(sys.argv[1].encode(),sys.stdin.buffer.read(),hashlib.sha256).digest()).decode())" "$1"; }
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
export NODE_PATH="$(npm root -g 2>/dev/null):/usr/lib/node_modules${NODE_PATH:+:$NODE_PATH}"
H='Content-Type: application/json'; N=$(date +%s); SCR=$(mktemp -d)

# ── snapshot + restore ──────────────────────────────────────────────────────────────────────────────────────────────────
q "drop table if exists wt_bak_pm; create table wt_bak_pm as select * from \"PaymentMethodConfig\"" >/dev/null
q "drop table if exists wt_bak_set; create table wt_bak_set as select * from \"Settings\" where key like 'payment.cashfree_%' or key in ('payment.active_gateway','payment.fallback_gateway','delivery.config')" >/dev/null
q "drop table if exists wt_bak_bd; create table wt_bak_bd as select * from \"BirthdayGiftConfig\"" >/dev/null
restore() {
  kill "$MOCK_PID" 2>/dev/null
  q "delete from \"PaymentMethodConfig\"; insert into \"PaymentMethodConfig\" select * from wt_bak_pm; drop table wt_bak_pm" >/dev/null
  q "delete from \"Settings\" where key like 'payment.cashfree_%' or key in ('payment.active_gateway','payment.fallback_gateway','delivery.config'); insert into \"Settings\" select * from wt_bak_set; drop table wt_bak_set" >/dev/null
  q "delete from \"BirthdayGiftConfig\"; insert into \"BirthdayGiftConfig\" select * from wt_bak_bd; drop table wt_bak_bd" >/dev/null
  q "delete from \"AdminUser\" where email like 'wt-%@example.com'" >/dev/null
  redis-cli --scan --pattern "rl:*" | xargs -r redis-cli del >/dev/null 2>&1
  redis-cli --scan --pattern "cache:*" | xargs -r redis-cli del >/dev/null 2>&1
  rm -rf "$SCR"
}
trap restore EXIT

# ── Cashfree mock ───────────────────────────────────────────────────────────────────────────────────────────────────────
cat > "$SCR/mock.js" <<'JS'
const http = require('http'); let log = []; let paid = true; let seq = Date.now() % 100000 * 10; const orders = {};
http.createServer((rq, rs) => {
  let b = ''; rq.on('data', (c) => (b += c)); rq.on('end', () => {
    const u = new URL(rq.url, 'http://x'); const send = (o, s = 200) => { rs.writeHead(s, { 'content-type': 'application/json' }); rs.end(JSON.stringify(o)); };
    if (u.pathname === '/__log') return send(log);
    if (u.pathname === '/__reset') { log = []; return send({}); }
    if (u.pathname === '/__set') { paid = u.searchParams.get('paid') === '1'; return send({ paid }); }
    const [, host, ...rest] = u.pathname.split('/'); const path = '/' + rest.join('/');
    let json = null; try { json = JSON.parse(b); } catch {}
    log.push({ host, path, method: rq.method, json });
    if (/cashfree/.test(host)) {
      if (rq.method === 'POST' && path === '/pg/orders') { orders[json.order_id] = json.order_amount; return send({ order_id: json.order_id, cf_order_id: 98765, payment_session_id: 'session_mock_' + json.order_id }); }
      if (/\/payments$/.test(path)) return send([{ payment_status: 'SUCCESS', cf_payment_id: 777000 + (++seq), payment_group: 'upi' }]);
      if (/\/refunds$/.test(path)) return send({ refund_id: json.refund_id, refund_status: 'PENDING' });
      const m = path.match(/^\/pg\/orders\/([^/]+)$/); if (m) return send({ order_id: m[1], order_status: paid ? 'PAID' : 'ACTIVE', order_amount: orders[m[1]] });
    }
    send({});
  });
}).listen(4598, '127.0.0.1');
JS
node "$SCR/mock.js" & MOCK_PID=$!; sleep 1
mlast() { curl -s "$MOCK/__log" | python3 -c "import sys,json,re
l=[x for x in json.load(sys.stdin) if re.search(sys.argv[1],x['host']+x['path'])]
d=l[-1] if l else {}
for k in sys.argv[2].split('.'):
  d=d.get(k) if isinstance(d,dict) else None
print('' if d is None else d)" "$1" "$2"; }

R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); A="Authorization: Bearer $(body "$R" | json accessToken)"
check "0 admin login" $(ok "$(code "$R")" 200) "$(code "$R")"
setk() { redis-cli --scan --pattern "rl:SETTINGS_WRITE*" 2>/dev/null | xargs -r redis-cli del >/dev/null 2>&1; req -X PATCH $API/admin/settings -H "$A" -H "$H" -d "$1" >/dev/null; }
setk '{"payment.cashfree_app_id":"CF_APP_WT_1234","payment.cashfree_secret_key":"cf_secret_wt_abcdef123456","payment.cashfree_webhook_secret":"cf_whsec_wt_987654","payment.cashfree_env":"sandbox","payment.active_gateway":"cashfree"}'
q "delete from \"Settings\" where key='payment.fallback_gateway'" >/dev/null
PD="$API/admin/payments-delivery"
pm() { req -X PATCH "$PD/methods/$1" -H "$A" -H "$H" -d "$2"; }
pm ONLINE '{"isEnabled":true,"config":{"prepaidDiscountType":"NONE"}}' >/dev/null
pm COD '{"isEnabled":true,"minOrderPaise":null,"maxOrderPaise":null,"blockedPincodes":[],"blockedSegmentIds":[],"config":{"feeType":"FLAT","feeFlatPaise":4900,"feeLabel":"COD handling fee","dailyCapPerCustomer":null}}' >/dev/null
req -X PUT $PD/delivery -H "$A" -H "$H" -d '{"config":{"mode":"FREE_ABOVE","flatPaise":4900,"freeAbovePaise":99900,"useZones":false}}' >/dev/null
WS="$API/admin/wallet"
wset() { req -X PUT $WS/settings -H "$A" -H "$H" -d "$1"; }
CFG() { # $1 = refunds destination, $2 = allowWithCod
  echo "{\"topup\":{\"enabled\":true,\"minPaise\":10000,\"maxPaise\":1000000,\"bonusTiers\":[{\"minPaise\":50000,\"type\":\"FLAT\",\"flatPaise\":2500,\"percentBp\":0,\"maxPaise\":null}]},\"usage\":{\"cashMaxPercentBp\":10000,\"promoMaxPercentBp\":2000,\"allowWithCod\":${2:-true}},\"promo\":{\"expiryDays\":90},\"cashback\":{\"enabled\":false,\"percentBp\":0,\"capPaise\":null,\"minOrderPaise\":null,\"returnWindowDays\":7},\"refunds\":{\"defaultDestination\":\"${1:-WALLET}\"},\"referral\":{\"enabled\":false,\"referrerRewardPaise\":0,\"refereeRewardPaise\":0,\"minOrderPaise\":0},\"birthday\":{\"enabled\":false,\"amountPaise\":0,\"expiryDays\":30},\"adminLimits\":{\"adminMaxPaise\":500000}}"
}

# ── customer, cart helpers ──────────────────────────────────────────────────────────────────────────────────────────────
reg() { # $1 tag [$2 referralCode] → sets C (auth header) CUST
  redis-cli --scan --pattern "rl:*" 2>/dev/null | xargs -r redis-cli del >/dev/null 2>&1   # signup / admin-adjust rate limits are per-IP: don't trip them here
  local email="wt$1$N@example.com" phone="8$(printf '%09d' $(( (N + RANDOM) % 1000000000 )))"
  R=$(req -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Wal\",\"lastName\":\"Let\",\"email\":\"$email\",\"phone\":\"$phone\",\"password\":\"Test@123456\",\"marketingConsent\":false,\"whatsappConsent\":false${2:+,\"referralCode\":\"$2\"}}")
  C="Authorization: Bearer $(body "$R" | json accessToken)"; CUST=$(q "select id from \"Customer\" where email='$email'")
}
CHEAP=$(curl -s $API/products/nutropact-multivitamin-daily | json variants.0.id)   # ₹699
q "update \"Inventory\" set quantity=greatest(quantity,500), \"reservedQuantity\"=0 where \"variantId\"='$CHEAP'" >/dev/null
ADDR='{"firstName":"Wal","lastName":"Let","addressLine1":"1 MG Road","city":"Mumbai","state":"Maharashtra","pincode":"400001","country":"IN","phone":"9876543210"}'
cart() { q "delete from \"CartItem\" where \"cartId\" in (select id from \"Cart\" where \"customerId\"='$CUST')" >/dev/null; req -X POST $API/cart/items -H "$H" -H "$C" -d "{\"variantId\":\"$CHEAP\",\"quantity\":${1:-1}}" >/dev/null; }
bal() { q "select coalesce((select \"cashBalancePaise\"||'|'||\"promoBalancePaise\" from \"Wallet\" where \"customerId\"='${1:-$CUST}'),'none')"; }
recon() { req $WS/reconcile -H "$A" | sed '$d' | json ok; }
ledger_ok() { # balance = ledger sum per bucket AND promo = unspent promo lots, for one customer
  q "select (w.\"cashBalancePaise\" = coalesce((select sum(\"amountPaise\") from \"WalletTransaction\" t where t.\"walletId\"=w.id and bucket='CASH'),0))
        and (w.\"promoBalancePaise\" = coalesce((select sum(\"amountPaise\") from \"WalletTransaction\" t where t.\"walletId\"=w.id and bucket='PROMO'),0))
        and (w.\"promoBalancePaise\" = coalesce((select sum(\"remainingForExpiryPaise\") from \"WalletTransaction\" t where t.\"walletId\"=w.id and bucket='PROMO' and \"amountPaise\">0),0))
      from \"Wallet\" w where w.\"customerId\"='${1:-$CUST}'"; }

# ── 1. off by default; settings + validation ───────────────────────────────────────────────────────────────────────────
reg a; CA="$C"; CUSTA=$CUST
R=$(req $WS/settings -H "$A"); check "1 wallet settings readable; wallet is OFF until enabled (WALLET row disabled)" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json enabled)" = False ] && [ "$(body "$R" | json config.refunds.defaultDestination)" = ORIGINAL ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
cart; R=$(req -X POST $API/orders/quote -H "$H" -H "$C" -d "{\"shippingAddress\":$ADDR,\"useWallet\":true}")
check "2 while off, checkout quote has no wallet block and prices are unchanged (₹748)" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json wallet)" = "" ] && [ "$(body "$R" | json breakdown.totalPaise)" = 74800 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | json wallet)"
check "3 customer wallet endpoint needs login (401)" $(ok "$(code "$(req $API/wallet/me)")" 401) "no 401"
check "4 admin wallet endpoints refuse a customer token (403)" $(ok "$(code "$(req $WS/dashboard -H "$C")")" 403) "no 403"
R=$(wset '{"config":{"usage":{"promoMaxPercentBp":20001}}}'); check "5 invalid settings rejected (promo cap > 100%) (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(wset '{"config":{"topup":{"minPaise":500000,"maxPaise":100000}}}'); check "6 min top-up above max rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $PD/methods/WALLET/primary -H "$A"); check "7 NutroPact Cash can never be the primary payment method (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(wset "{\"enabled\":true,\"config\":$(CFG WALLET)}")
check "8 wallet enabled with top-ups ₹100–₹10,000, ₹25 bonus from ₹500, promo ≤ 20% per order; audit-logged" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json enabled)" = True ] && [ "$(q "select count(*) from \"AuditLog\" where action='WALLET_SETTINGS' and \"createdAt\" > now() - interval '1 minute'")" -ge 1 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
check "9 the WALLET payment-method row is now enabled and still not primary" $(ok "$(q "select \"isEnabled\"::text||'|'||\"isPrimary\"::text from \"PaymentMethodConfig\" where code='WALLET'")" "true|false") "$(q "select \"isEnabled\",\"isPrimary\" from \"PaymentMethodConfig\" where code='WALLET'")"
R=$(req $API/wallet/me -H "$C"); check "10 new customer: ₹0 cash, ₹0 promo, top-up limits shown" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json balancePaise)" = 0 ] && [ "$(body "$R" | json topup.minPaise)" = 10000 ] && [ "$(body "$R" | json enabled)" = True ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"

# ── 2. top-up through the gateway: signature, amount, retries ──────────────────────────────────────────────────────────
R=$(req -X POST $API/wallet/me/topups -H "$C" -H "$H" -d '{"amountPaise":5000}'); check "11 top-up below the ₹100 minimum rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/wallet/me/topups -H "$C" -H "$H" -d '{"amountPaise":50000,"bonusPaise":999999}'); check "12 client can't send its own bonus (unknown field → 400)" $(ok "$(code "$R")" 400) "$(code "$R")"
curl -s "$MOCK/__reset" >/dev/null
R=$(req -X POST $API/wallet/me/topups -H "$C" -H "$H" -d '{"amountPaise":50000}'); T1=$(body "$R" | json topupId); G1=$(body "$R" | json gatewayOrderId)
check "13 top-up ₹500 created on Cashfree (sdk session), bonus ₹25 fixed server-side" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | json gateway)" = cashfree ] && [ "$(body "$R" | json bonusPaise)" = 2500 ] && [ -n "$(body "$R" | json checkoutData.paymentSessionId)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
check "14 gateway asked for exactly ₹500 (server amount, rupees)" $(python3 -c "print(0 if abs(float('$(mlast 'cashfree.*/pg/orders$' json.order_amount)' or 0)-500)<0.001 else 1)") "$(mlast 'cashfree.*/pg/orders$' json.order_amount)"
check "15 nothing credited before payment is proven" $(ok "$(bal)" "0|0") "$(bal)"
WB="{\"type\":\"PAYMENT_SUCCESS_WEBHOOK\",\"data\":{\"order\":{\"order_id\":\"$G1\",\"order_amount\":500},\"payment\":{\"cf_payment_id\":91$N,\"payment_group\":\"upi\",\"payment_amount\":500}}}"
R=$(req -X POST $API/payments/webhook -H "$H" -H "x-webhook-signature: bm90LXRoZS1yaWdodC1zaWc=" -d "$WB")
check "16 forged webhook (bad signature) → 401, nothing credited" $([ "$(code "$R")" = 401 ] && [ "$(bal)" = "0|0" ] && echo 0 || echo 1) "$(code "$R") $(bal)"
SIG=$(printf '%s' "$WB" | hmac64 cf_whsec_wt_987654)
R=$(req -X POST $API/payments/webhook -H "$H" -H "x-webhook-signature: $SIG" -d "$WB")
check "17 signed webhook credits ₹500 cash + ₹25 promo bonus" $([ "$(code "$R")" = 200 ] && [ "$(bal)" = "50000|2500" ] && echo 0 || echo 1) "$(code "$R") $(bal)"
for i in 1 2 3; do req -X POST $API/payments/webhook -H "$H" -H "x-webhook-signature: $SIG" -d "$WB" >/dev/null; done
R=$(req -X POST $API/wallet/me/topups/verify -H "$C" -H "$H" -d "{\"topupId\":\"$T1\",\"gatewayOrderId\":\"$G1\"}")
check "18 webhook retried 3× + browser verify → still credited once (2 ledger rows, balance unchanged)" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json status)" = PAID ] && [ "$(bal)" = "50000|2500" ] && [ "$(q "select count(*) from \"WalletTransaction\" where \"idempotencyKey\" like 'topup:$T1%'")" = 2 ] && echo 0 || echo 1) "$(code "$R") $(bal) $(q "select count(*) from \"WalletTransaction\" where \"idempotencyKey\" like 'topup:$T1%'")"
R=$(req -X POST $API/wallet/me/topups -H "$C" -H "$H" -d '{"amountPaise":20000}'); T2=$(body "$R" | json topupId); G2=$(body "$R" | json gatewayOrderId)
WB2="{\"type\":\"PAYMENT_SUCCESS_WEBHOOK\",\"data\":{\"order\":{\"order_id\":\"$G2\"},\"payment\":{\"cf_payment_id\":92$N,\"payment_amount\":1.00}}}"
req -X POST $API/payments/webhook -H "$H" -H "x-webhook-signature: $(printf '%s' "$WB2" | hmac64 cf_whsec_wt_987654)" -d "$WB2" >/dev/null
check "19 signed webhook with the WRONG amount (₹1 for a ₹200 top-up) credits nothing" $([ "$(bal)" = "50000|2500" ] && [ "$(q "select status from \"WalletTopup\" where id='$T2'")" = PENDING ] && echo 0 || echo 1) "$(bal) $(q "select status from \"WalletTopup\" where id='$T2'")"
reg other; R=$(req -X POST $API/wallet/me/topups/verify -H "$C" -H "$H" -d "{\"topupId\":\"$T1\",\"gatewayOrderId\":\"$G1\"}")
check "20 another customer can't verify / read someone else's top-up (404)" $([ "$(code "$R")" = 404 ] && [ "$(code "$(req $API/wallet/me/topups/$T1 -H "$C")")" = 404 ] && echo 0 || echo 1) "$(code "$R")"
C="$CA"; CUST=$CUSTA
R=$(req -X POST $API/wallet/me/topups/verify -H "$C" -H "$H" -d "{\"topupId\":\"$T2\",\"gatewayOrderId\":\"$G2\"}")
check "21 browser verify (server-side Cashfree check, ₹200 paid) credits the ₹200 top-up once" $([ "$(code "$R")" = 200 ] && [ "$(bal)" = "70000|2500" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200) $(bal)"
check "22 ledger reconciles after top-ups (balance = ledger sum = unspent promo lots)" $(ok "$(ledger_ok)" t) "$(ledger_ok)"
req -X POST $API/admin/customers/$CUST/wallet/adjust -H "$A" -H "$H" -d '{"direction":"DEBIT","bucket":"CASH","amountPaise":20000,"reason":"test: back to the done-when balance"}' >/dev/null
check "23 balance back to ₹500 cash + ₹25 promo, still reconciled" $([ "$(bal)" = "50000|2500" ] && [ "$(ledger_ok)" = t ] && echo 0 || echo 1) "$(bal) $(ledger_ok)"

# ── 3. DONE WHEN: ₹300 from the wallet + the rest online → cancel → refund to wallet → reconciles ────────────────────────
cart; R=$(req -X POST $API/orders/quote -H "$H" -H "$C" -d "{\"shippingAddress\":$ADDR,\"useWallet\":true,\"walletMaxPaise\":30000}"); QB=$(body "$R")
mq() { echo "$QB" | python3 -c "import sys,json;m=[x for x in json.load(sys.stdin)['methods'] if x['code']==sys.argv[1]];print(json.dumps(m[0]) if m else '{}')" "$1" | json "$2"; }
check "24 quote: ₹748 order, ₹300 from wallet (₹25 promo + ₹275 cash), ₹448 to pay online" $([ "$(echo "$QB" | json wallet.appliedPaise)" = 30000 ] && [ "$(echo "$QB" | json wallet.appliedPromoPaise)" = 2500 ] && [ "$(echo "$QB" | json wallet.appliedCashPaise)" = 27500 ] && [ "$(mq ONLINE payNowPaise)" = 44800 ] && [ "$(mq ONLINE totalPaise)" = 74800 ] && echo 0 || echo 1) "$(echo "$QB" | json wallet) $(mq ONLINE payNowPaise)"
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"PREPAID\",\"useWallet\":true,\"walletMaxPaise\":30000}"); O1=$(body "$R" | json orderId); ON1=$(body "$R" | json orderNumber)
check "25 order placed (201): walletPaise 30000 (cash 27500 + promo 2500), online payment row ₹448" $([ "$(code "$R")" = 201 ] && [ "$(q "select \"walletPaise\"||'|'||\"walletCashPaise\"||'|'||\"walletPromoPaise\"||'|'||\"totalAmount\"::text from \"Order\" where id='$O1'")" = "30000|27500|2500|748.00" ] && [ "$(q "select amount::text from \"Payment\" where \"orderId\"='$O1'")" = 448.00 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200) $(q "select \"walletPaise\",\"totalAmount\" from \"Order\" where id='$O1'")"
check "26 wallet debited in the same transaction: ₹225 cash left, promo used, two DEBIT_ORDER rows" $([ "$(bal)" = "22500|0" ] && [ "$(q "select count(*) from \"WalletTransaction\" where \"referenceId\"='$O1' and type='DEBIT_ORDER'")" = 2 ] && echo 0 || echo 1) "$(bal)"
curl -s "$MOCK/__reset" >/dev/null; curl -s "$MOCK/__set?paid=1" >/dev/null
R=$(req -X POST $API/payments/create-order -H "$C" -H "$H" -d "{\"orderId\":\"$O1\"}"); GO1=$(body "$R" | json gatewayOrderId)
check "27 the gateway is asked for ₹448 only (not ₹748)" $([ "$(code "$R")" = 200 ] && python3 -c "import sys;sys.exit(0 if abs(float('$(mlast 'cashfree.*/pg/orders$' json.order_amount)' or 0)-448)<0.001 else 1)" && echo 0 || echo 1) "$(code "$R") $(mlast 'cashfree.*/pg/orders$' json.order_amount)"
R=$(req -X POST $API/payments/verify-gateway -H "$C" -H "$H" -d "{\"orderId\":\"$O1\",\"gatewayOrderId\":\"$GO1\"}")
check "28 online ₹448 verified → order PAID" $(ok "$(q "select \"paymentStatus\" from \"Order\" where id='$O1'")" PAID) "$(code "$R") $(body "$R" | head -c 200) $(q "select status,\"paymentStatus\" from \"Order\" where id='$O1'")"
R=$(req -X POST $API/orders/$ON1/cancel -H "$C")
check "29 customer cancels the paid order (200)" $([ "$(code "$R")" = 200 ] && [ "$(q "select status from \"Order\" where id='$O1'")" = CANCELLED ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
check "30 refund lands in the wallet: ₹300 wallet part + ₹448 online part → ₹948 cash, ₹25 promo" $(ok "$(bal)" "94800|2500") "$(bal)"
check "31 refunded promo keeps a future expiry (≥ 7 days)" $(ok "$(q "select count(*) from \"WalletTransaction\" where \"referenceId\"='$O1' and type='CREDIT_REFUND' and bucket='PROMO' and \"expiresAt\" > now() + interval '6 days'")" 1) "$(q "select bucket,\"expiresAt\" from \"WalletTransaction\" where \"referenceId\"='$O1' and type='CREDIT_REFUND'")"
check "32 refund keys are refund:<orderId>:1 (+:promo, +:payment:<id>), order REFUNDED, no gateway refund flagged" $([ "$(q "select count(*) from \"WalletTransaction\" where \"idempotencyKey\" like 'refund:$O1:1%'")" = 3 ] && [ "$(q "select \"paymentStatus\"||'|'||coalesce(metadata->>'refundRequired','false') from \"Order\" where id='$O1'")" = "REFUNDED|false" ] && [ "$(q "select count(*) from \"Refund\" where \"orderId\"='$O1' and status='PROCESSED' and \"providerRefundId\" like 'wallet:%'")" = 1 ] && echo 0 || echo 1) "$(q "select \"idempotencyKey\" from \"WalletTransaction\" where \"referenceId\"='$O1'") $(q "select \"paymentStatus\",metadata->>'refundRequired' from \"Order\" where id='$O1'")"
check "33 DONE WHEN: ledger reconciles for this customer and globally" $([ "$(ledger_ok)" = t ] && [ "$(recon)" = True ] && echo 0 || echo 1) "$(ledger_ok) $(req $WS/reconcile -H "$A" | sed '$d' | head -c 300)"
check "34 no gateway refund was requested for the wallet-destination refund" $(ok "$(curl -s "$MOCK/__log" | python3 -c "import sys,json;print(len([x for x in json.load(sys.stdin) if x['path'].endswith('/refunds')]))")" 0) "refund call made"

# ── 4. refund idempotency ───────────────────────────────────────────────────────────────────────────────────────────────
ROWS=$(q "select count(*) from \"WalletTransaction\" where \"referenceId\"='$O1'")
R=$(req -X POST $API/orders/$ON1/cancel -H "$C"); R2=$(req -X PATCH $API/admin/orders/$O1/status -H "$A" -H "$H" -d '{"status":"CANCELLED","note":"again"}')
check "35 cancelling twice (customer + admin) is refused and adds nothing to the ledger" $([ "$(code "$R")" -ge 400 ] && [ "$(code "$R2")" -ge 400 ] && [ "$(q "select count(*) from \"WalletTransaction\" where \"referenceId\"='$O1'")" = "$ROWS" ] && [ "$(bal)" = "94800|2500" ] && echo 0 || echo 1) "$(code "$R") $(code "$R2") $(bal)"
R=$(req -X POST $API/admin/payments/$O1/wallet-return -H "$A" -H "$H" -d '{"reason":"double click"}')
R2=$(req -X POST $API/admin/payments/$O1/refund -H "$A" -H "$H" -d '{"amount":448,"reason":"again","destination":"WALLET"}')
check "36 'return wallet money' and 'refund to wallet' after a full refund are refused; balance unchanged" $([ "$(code "$R")" = 400 ] && [ "$(code "$R2")" -ge 400 ] && [ "$(bal)" = "94800|2500" ] && echo 0 || echo 1) "$(code "$R") $(code "$R2") $(bal)"
OUT=$(for i in 1 2 3 4; do (req -X PATCH $API/admin/orders/$O1/status -H "$A" -H "$H" -d '{"status":"CANCELLED","note":"race"}' | tail -1) & done; wait $(jobs -p))
check "37 four parallel cancels of the same order: no extra refund rows" $([ "$(q "select count(*) from \"WalletTransaction\" where \"referenceId\"='$O1'")" = "$ROWS" ] && echo 0 || echo 1) "$OUT"
q "insert into \"WalletTransaction\"(id,\"walletId\",type,bucket,\"amountPaise\",\"balanceAfterPaise\",\"idempotencyKey\") select 'wt_dup_$N', id,'CREDIT_REFUND','CASH',100,100,'refund:$O1:1' from \"Wallet\" where \"customerId\"='$CUST'" >/dev/null 2>&1
check "38 the DB itself refuses a second ledger row with the same idempotency key" $(ok "$(q "select count(*) from \"WalletTransaction\" where id='wt_dup_$N'")" 0) "duplicate key accepted"

# ── 5. ledger invariants at the database level ─────────────────────────────────────────────────────────────────────────
q "update \"Wallet\" set \"cashBalancePaise\"=-1 where \"customerId\"='$CUST'" >/dev/null 2>&1
check "39 CHECK: a wallet balance can never go negative" $(ok "$(q "select \"cashBalancePaise\" >= 0 from \"Wallet\" where \"customerId\"='$CUST'")" t) "negative accepted"
q "insert into \"WalletTransaction\"(id,\"walletId\",type,bucket,\"amountPaise\",\"balanceAfterPaise\",\"idempotencyKey\") select 'wt_zero_$N', id,'CREDIT_ADMIN','CASH',0,0,'wt-zero-$N' from \"Wallet\" where \"customerId\"='$CUST'" >/dev/null 2>&1
check "40 CHECK: zero-amount ledger rows are rejected" $(ok "$(q "select count(*) from \"WalletTransaction\" where id='wt_zero_$N'")" 0) "zero row accepted"
q "update \"Order\" set \"walletPaise\"=1 where id='$O1'" >/dev/null 2>&1
check "41 CHECK: order wallet split must add up (walletPaise = cash + promo)" $(ok "$(q "select \"walletPaise\" from \"Order\" where id='$O1'")" 30000) "split broken"

# ── 6. concurrent double-spend ───────────────────────────────────────────────────────────────────────────────────────────
reg ds; CDS="$C"; CUSTDS=$CUST
R=$(req -X POST $API/admin/customers/$CUSTDS/wallet/adjust -H "$A" -H "$H" -d '{"direction":"CREDIT","bucket":"CASH","amountPaise":50000,"reason":"double-spend test"}')
check "42 admin credit ₹500 (SUPER_ADMIN), audit-logged" $([ "$(code "$R")" = 201 ] && [ "$(bal)" = "50000|0" ] && [ "$(q "select count(*) from \"AuditLog\" where action='WALLET_CREDIT' and \"entityId\"='$CUSTDS'")" = 1 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
cart
PIDS=""; for i in 1 2 3 4 5; do (req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"PREPAID\",\"useWallet\":true}" > "$SCR/ds$i") & PIDS="$PIDS $!"; done; wait $PIDS
DEB=$(q "select coalesce(-sum(\"amountPaise\"),0) from \"WalletTransaction\" t join \"Wallet\" w on w.id=t.\"walletId\" where w.\"customerId\"='$CUSTDS' and t.type='DEBIT_ORDER'")
WORD=$(q "select count(*) from \"Order\" where \"customerId\"='$CUSTDS' and \"walletPaise\">0")
check "43 five parallel orders on a ₹500 wallet: total spent ≤ ₹500, balance ≥ 0, one wallet order" $([ "$DEB" -le 50000 ] && [ "$DEB" -gt 0 ] && [ "$(q "select \"cashBalancePaise\" >= 0 from \"Wallet\" where \"customerId\"='$CUSTDS'")" = t ] && [ "$WORD" = 1 ] && echo 0 || echo 1) "spent=$DEB walletOrders=$WORD codes=$(for i in 1 2 3 4 5; do tail -1 $SCR/ds$i; done | tr '\n' ' ')"
check "44 the losers got a clear error (409 balance changed / cart gone), no half-made orders" $([ "$(q "select count(*) from \"Order\" where \"customerId\"='$CUSTDS'")" = "$(grep -lx 201 $SCR/ds* 2>/dev/null | wc -l | tr -d ' ')" ] && echo 0 || echo 1) "orders=$(q "select count(*) from \"Order\" where \"customerId\"='$CUSTDS'") 201s=$(grep -lx 201 $SCR/ds* | wc -l)"
req -X POST $API/admin/customers/$CUSTDS/wallet/adjust -H "$A" -H "$H" -d '{"direction":"CREDIT","bucket":"CASH","amountPaise":50000,"reason":"top again"}' >/dev/null
B0=$(q "select \"cashBalancePaise\" from \"Wallet\" where \"customerId\"='$CUSTDS'")
PIDS=""; for i in 1 2 3 4 5 6; do (req -X POST $API/admin/customers/$CUSTDS/wallet/adjust -H "$A" -H "$H" -d "{\"direction\":\"DEBIT\",\"bucket\":\"CASH\",\"amountPaise\":20000,\"reason\":\"parallel $i\"}" | tail -1 > "$SCR/ad$i") & PIDS="$PIDS $!"; done; wait $PIDS
OKS=$(cat $SCR/ad* | grep -o 201 | wc -l | tr -d ' '); B1=$(q "select \"cashBalancePaise\" from \"Wallet\" where \"customerId\"='$CUSTDS'")
check "45 six parallel ₹200 debits: exactly floor(balance/₹200) succeed, the rest 409, balance never negative" $([ "$OKS" = $((B0 / 20000)) ] && [ "$B1" = $((B0 - OKS * 20000)) ] && [ "$B1" -ge 0 ] && echo 0 || echo 1) "start=$B0 ok=$OKS end=$B1 codes=$(cat $SCR/ad* | tr '\n' ' ')"
check "46 ledger still reconciles after the races" $(ok "$(ledger_ok)" t) "$(ledger_ok)"

# ── 7. full wallet payment, COD rules, frozen wallet ───────────────────────────────────────────────────────────────────
req -X POST $API/admin/customers/$CUSTDS/wallet/adjust -H "$A" -H "$H" -d '{"direction":"CREDIT","bucket":"CASH","amountPaise":100000,"reason":"full pay test"}' >/dev/null
cart; R=$(req -X POST $API/orders/quote -H "$H" -H "$C" -d "{\"shippingAddress\":$ADDR,\"useWallet\":true}")
check "47 quote: wallet covers the whole ₹748 → method WALLET, nothing to pay" $([ "$(body "$R" | json wallet.coversAll)" = True ] && [ "$(body "$R" | json method)" = WALLET ] && echo 0 || echo 1) "$(body "$R" | json wallet) $(body "$R" | json method)"
BEFORE=$(q "select \"cashBalancePaise\" from \"Wallet\" where \"customerId\"='$CUSTDS'")
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"PREPAID\",\"useWallet\":true}"); OW=$(body "$R" | json orderId)
check "48 full-wallet order completes without the gateway: WALLET, CONFIRMED, PAID, no Payment row" $([ "$(code "$R")" = 201 ] && [ "$(q "select \"paymentMethod\"||'|'||status||'|'||\"paymentStatus\"||'|'||\"walletPaise\" from \"Order\" where id='$OW'")" = "WALLET|CONFIRMED|PAID|74800" ] && [ "$(q "select count(*) from \"Payment\" where \"orderId\"='$OW'")" = 0 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200) $(q "select \"paymentMethod\",status,\"paymentStatus\" from \"Order\" where id='$OW'")"
check "49 exactly ₹748 left the wallet" $(ok "$((BEFORE - $(q "select \"cashBalancePaise\" from \"Wallet\" where \"customerId\"='$CUSTDS'")))" 74800) "before=$BEFORE"
R=$(req -X PATCH $API/admin/orders/$OW/status -H "$A" -H "$H" -d '{"status":"CANCELLED","note":"admin cancel"}')
check "50 admin cancels the WALLET order → ₹748 straight back to the wallet, order REFUNDED" $([ "$(q "select \"cashBalancePaise\" from \"Wallet\" where \"customerId\"='$CUSTDS'")" = "$BEFORE" ] && [ "$(q "select \"paymentStatus\" from \"Order\" where id='$OW'")" = REFUNDED ] && echo 0 || echo 1) "$(code "$R") $(q "select \"cashBalancePaise\" from \"Wallet\" where \"customerId\"='$CUSTDS'") $(q "select \"paymentStatus\" from \"Order\" where id='$OW'")"
cart; R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"WALLET\"}"); OW2=$(body "$R" | json orderId)
check "51 paymentMethod WALLET (no toggle) with enough balance → paid in full from the wallet" $([ "$(code "$R")" = 201 ] && [ "$(q "select \"paymentMethod\"||'|'||\"paymentStatus\" from \"Order\" where id='$OW2'")" = "WALLET|PAID" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
q "delete from \"CartItem\" where \"cartId\" in (select id from \"Cart\" where \"customerId\"='$CUSTDS')" >/dev/null
reg cod; CCOD="$C"; req -X POST $API/admin/customers/$CUST/wallet/adjust -H "$A" -H "$H" -d '{"direction":"CREDIT","bucket":"CASH","amountPaise":20000,"reason":"cod test"}' >/dev/null
cart; R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"WALLET\"}")
check "51b paymentMethod WALLET when ₹200 doesn't cover ₹748 → 409 WALLET_INSUFFICIENT, nothing debited" $([ "$(code "$R")" = 409 ] && body "$R" | grep -q WALLET_INSUFFICIENT && [ "$(bal)" = "20000|0" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200) $(bal)"
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"COD\",\"useWallet\":true}"); OC=$(body "$R" | json orderId)
check "52 COD + ₹200 wallet: courier collects ₹597 (₹748 + ₹49 fee − ₹200), COD payment row ₹597" $([ "$(code "$R")" = 201 ] && [ "$(q "select \"codAmountPaise\"||'|'||\"walletPaise\" from \"Order\" where id='$OC'")" = "59700|20000" ] && [ "$(q "select amount::text from \"Payment\" where \"orderId\"='$OC'")" = 597.00 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200) $(q "select \"codAmountPaise\",\"walletPaise\" from \"Order\" where id='$OC'")"
R=$(req -X POST $API/orders/$(body "$R" | json orderNumber)/cancel -H "$C")
check "53 cancelling the COD order returns the ₹200 wallet part, no gateway refund flagged" $([ "$(bal)" = "20000|0" ] && [ "$(q "select coalesce(metadata->>'refundRequired','false') from \"Order\" where id='$OC'")" = false ] && echo 0 || echo 1) "$(code "$R") $(bal)"
wset "{\"config\":$(CFG WALLET false)}" >/dev/null
cart; R=$(req -X POST $API/orders/quote -H "$H" -H "$C" -d "{\"shippingAddress\":$ADDR,\"useWallet\":true}"); QB=$(body "$R")
check "54 'wallet + COD' switched off: COD shown unavailable with a reason while the wallet is used" $([ "$(mq COD eligible)" = False ] && echo "$(mq COD reason)" | grep -qi "combined" && echo 0 || echo 1) "$(mq COD eligible) $(mq COD reason)"
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"COD\",\"useWallet\":true}")
check "55 server refuses a COD + wallet order then (409), wallet untouched" $([ "$(code "$R")" = 409 ] && [ "$(bal)" = "20000|0" ] && echo 0 || echo 1) "$(code "$R") $(bal)"
wset "{\"config\":$(CFG WALLET true)}" >/dev/null
R=$(req -X POST $API/admin/customers/$CUST/wallet/freeze -H "$A" -H "$H" -d '{}'); check "56 freezing needs a reason (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/admin/customers/$CUST/wallet/freeze -H "$A" -H "$H" -d '{"reason":"chargeback review"}')
check "57 wallet frozen (audit-logged)" $([ "$(code "$R")" = 200 ] && [ "$(q "select status from \"Wallet\" where \"customerId\"='$CUST'")" = FROZEN ] && [ "$(q "select count(*) from \"AuditLog\" where action='WALLET_FREEZE' and \"entityId\"='$CUST'")" = 1 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req -X POST $API/orders/quote -H "$H" -H "$C" -d "{\"shippingAddress\":$ADDR,\"useWallet\":true}")
R2=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"PREPAID\",\"useWallet\":true}")
R3=$(req -X POST $API/wallet/me/topups -H "$C" -H "$H" -d '{"amountPaise":50000}')
check "58 frozen: quote says on hold, order with wallet 409, top-up 409, balance untouched" $([ "$(body "$R" | json wallet.usable)" = False ] && [ "$(code "$R2")" = 409 ] && [ "$(code "$R3")" = 409 ] && [ "$(bal)" = "20000|0" ] && echo 0 || echo 1) "$(body "$R" | json wallet.reason) $(code "$R2") $(code "$R3")"
req -X POST $API/admin/customers/$CUST/wallet/unfreeze -H "$A" >/dev/null
check "59 unfrozen" $(ok "$(q "select status from \"Wallet\" where \"customerId\"='$CUST'")" ACTIVE) "still frozen"

# ── 8. manual adjustments: reason + role limits ─────────────────────────────────────────────────────────────────────────
R=$(req -X POST $API/admin/customers/$CUST/wallet/adjust -H "$A" -H "$H" -d '{"direction":"CREDIT","bucket":"CASH","amountPaise":1000,"reason":"  "}')
check "60 manual change without a reason is refused (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
RID="wt-req-$N-abcdef"
R=$(req -X POST $API/admin/customers/$CUST/wallet/adjust -H "$A" -H "$H" -d "{\"direction\":\"CREDIT\",\"bucket\":\"CASH\",\"amountPaise\":1000,\"reason\":\"goodwill\",\"requestId\":\"$RID\"}")
R2=$(req -X POST $API/admin/customers/$CUST/wallet/adjust -H "$A" -H "$H" -d "{\"direction\":\"CREDIT\",\"bucket\":\"CASH\",\"amountPaise\":1000,\"reason\":\"goodwill\",\"requestId\":\"$RID\"}")
check "61 a double-clicked adjustment (same requestId) is applied once" $([ "$(bal)" = "21000|0" ] && [ "$(body "$R2" | json duplicate)" = True ] && echo 0 || echo 1) "$(bal) $(body "$R2" | json duplicate)"
R=$(req -X POST $API/admin/customers/$CUST/wallet/adjust -H "$A" -H "$H" -d '{"direction":"DEBIT","bucket":"CASH","amountPaise":9999999,"reason":"too much"}')
check "62 a debit above the balance is refused (409), balance unchanged" $([ "$(code "$R")" = 409 ] && [ "$(bal)" = "21000|0" ] && echo 0 || echo 1) "$(code "$R") $(bal)"
HASH=$(q "select \"passwordHash\" from \"AdminUser\" where email='admin@nutropact.com'")
q "insert into \"AdminUser\"(id,email,\"passwordHash\",\"firstName\",\"lastName\",role,\"updatedAt\") values ('wt_admin_$N','wt-admin-$N@example.com','$HASH','Wal','Admin','ADMIN',now()),('wt_mgr_$N','wt-mgr-$N@example.com','$HASH','Wal','Mgr','MANAGER',now())" >/dev/null
AA="Authorization: Bearer $(req -X POST $API/admin/auth/login -H "$H" -d "{\"email\":\"wt-admin-$N@example.com\",\"password\":\"Admin@123456\"}" | sed '$d' | json accessToken)"
AM="Authorization: Bearer $(req -X POST $API/admin/auth/login -H "$H" -d "{\"email\":\"wt-mgr-$N@example.com\",\"password\":\"Admin@123456\"}" | sed '$d' | json accessToken)"
R=$(req -X POST $API/admin/customers/$CUST/wallet/adjust -H "$AA" -H "$H" -d '{"direction":"CREDIT","bucket":"CASH","amountPaise":600000,"reason":"over limit"}')
R2=$(req -X POST $API/admin/customers/$CUST/wallet/adjust -H "$AA" -H "$H" -d '{"direction":"CREDIT","bucket":"PROMO","amountPaise":5000,"reason":"within limit"}')
check "63 ADMIN role: ₹6,000 (> ₹5,000 limit) refused 403, ₹50 promo allowed" $([ "$(code "$R")" = 403 ] && [ "$(code "$R2")" = 201 ] && [ "$(bal)" = "21000|5000" ] && echo 0 || echo 1) "$(code "$R") $(code "$R2") $(bal)"
R=$(req -X POST $API/admin/customers/$CUST/wallet/adjust -H "$AM" -H "$H" -d '{"direction":"CREDIT","bucket":"CASH","amountPaise":100,"reason":"manager"}')
R2=$(req $API/admin/customers/$CUST/wallet -H "$AM")
check "64 MANAGER can view the wallet but not change it (403)" $([ "$(code "$R")" = 403 ] && [ "$(code "$R2")" = 200 ] && echo 0 || echo 1) "$(code "$R") $(code "$R2")"
R=$(req $API/admin/customers/$CUST/wallet -H "$A")
check "65 admin customer wallet: balances, audit trail with reasons, reconciled" $([ "$(body "$R" | json wallet.balancePaise)" = 26000 ] && [ "$(body "$R" | json reconciled)" = True ] && [ "$(body "$R" | python3 -c "import sys,json;print(len(json.load(sys.stdin)['audit']))")" -ge 3 ] && echo 0 || echo 1) "$(body "$R" | head -c 300)"

# ── 9. promo expiry + 7-day reminder ────────────────────────────────────────────────────────────────────────────────────
LOT=$(q "select t.id from \"WalletTransaction\" t join \"Wallet\" w on w.id=t.\"walletId\" where w.\"customerId\"='$CUST' and t.type='CREDIT_ADMIN' and t.bucket='PROMO'")
q "update \"WalletTransaction\" set \"expiresAt\"=now() + interval '3 days' where id='$LOT'" >/dev/null
R=$(req -X POST $WS/jobs/expiry-reminders/run -H "$A"); R2=$(req -X POST $WS/jobs/expiry-reminders/run -H "$A")
check "66 7-day-ahead expiry reminder sent once per credit (second run reminds nobody new)" $([ "$(q "select \"expiryNotifiedAt\" is not null from \"WalletTransaction\" where id='$LOT'")" = t ] && [ "$(body "$R" | json reminded)" -ge 1 ] && [ "$(body "$R2" | json lots)" = 0 ] && echo 0 || echo 1) "$(body "$R") / $(body "$R2")"
R=$(req $API/wallet/me -H "$C"); check "67 customer sees the expiring promo with its date" $([ "$(body "$R" | json expiring.0.paise)" = 5000 ] && [ -n "$(body "$R" | json expiring.0.expiresAt)" ] && echo 0 || echo 1) "$(body "$R" | json expiring)"
q "update \"WalletTransaction\" set \"expiresAt\"=now() - interval '1 minute' where id='$LOT'" >/dev/null
R=$(req -X POST $WS/jobs/expiry/run -H "$A"); req -X POST $WS/jobs/expiry/run -H "$A" >/dev/null
check "68 daily expiry removes the unspent ₹50 promo once (DEBIT_EXPIRY key expiry:<credit>), cash untouched" $([ "$(bal)" = "21000|0" ] && [ "$(q "select count(*) from \"WalletTransaction\" where \"idempotencyKey\"='expiry:$LOT' and \"amountPaise\"=-5000")" = 1 ] && echo 0 || echo 1) "$(bal) $(body "$R")"
check "69 ledger reconciles after expiry" $(ok "$(ledger_ok)" t) "$(ledger_ok)"

# ── 10. cashback, referral, birthday ────────────────────────────────────────────────────────────────────────────────────
CODE=$(req $API/wallet/me -H "$CA" | sed '$d' | json referral.code)
check "70 referral code only appears once referrals are on" $([ -z "$CODE" ] && echo 0 || echo 1) "code=$CODE"
CB=$(CFG WALLET | python3 -c "import sys,json;d=json.load(sys.stdin);d['cashback'].update(enabled=True,percentBp=500,capPaise=3000,returnWindowDays=0);d['referral'].update(enabled=True,referrerRewardPaise=10000,refereeRewardPaise=5000,minOrderPaise=50000);d['birthday'].update(enabled=True,amountPaise=10000,expiryDays=30);print(json.dumps(d))")
R=$(wset "{\"config\":$CB}"); check "71 cashback 5% (cap ₹30), referral ₹100/₹50, birthday ₹100 switched on; start dates stamped" $([ "$(code "$R")" = 200 ] && [ -n "$(body "$R" | json config.cashback.startsAt)" ] && [ -n "$(body "$R" | json config.referral.startsAt)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
CODE=$(req $API/wallet/me -H "$CA" | sed '$d' | json referral.code)
check "72 referrer gets a stable referral code" $([ -n "$CODE" ] && [ "$(req $API/wallet/me -H "$CA" | sed '$d' | json referral.code)" = "$CODE" ] && echo 0 || echo 1) "code=$CODE"
reg ref "$CODE"; CREF="$C"; CUSTREF=$CUST
check "73 new customer signed up with the code is linked to the referrer" $(ok "$(q "select \"referredById\" from \"Customer\" where id='$CUSTREF'")" "$CUSTA") "$(q "select \"referredById\" from \"Customer\" where id='$CUSTREF'")"
reg bogus "NOSUCHCODE1"; check "74 an unknown referral code doesn't block signup (customer created, no referrer)" $([ -n "$CUST" ] && [ -z "$(q "select \"referredById\" from \"Customer\" where id='$CUST'")" ] && echo 0 || echo 1) "cust=$CUST"
C="$CREF"; CUST=$CUSTREF; cart
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"COD\"}"); OREF=$(body "$R" | json orderId)
q "update \"Order\" set status='DELIVERED', \"paymentStatus\"='PAID' where id='$OREF'; insert into \"OrderStatusHistory\"(id,\"orderId\",\"fromStatus\",\"toStatus\",note,\"createdBy\",\"createdAt\") values ('wt_h_$N','$OREF','SHIPPED','DELIVERED','test','test',now() - interval '1 minute')" >/dev/null
R=$(req -X POST $WS/jobs/cashback/run -H "$A"); req -X POST $WS/jobs/cashback/run -H "$A" >/dev/null
check "75 cashback after delivery + return window: 5% of ₹797 = ₹39.85 capped at ₹30, promo, once" $([ "$(q "select \"amountPaise\"||'|'||bucket from \"WalletTransaction\" where \"idempotencyKey\"='cashback:$OREF'")" = "3000|PROMO" ] && [ "$(q "select count(*) from \"WalletTransaction\" where \"idempotencyKey\"='cashback:$OREF'")" = 1 ] && echo 0 || echo 1) "$(body "$R") $(q "select \"amountPaise\",bucket from \"WalletTransaction\" where \"idempotencyKey\"='cashback:$OREF'")"
check "76 orders placed before cashback was switched on earn nothing" $(ok "$(q "select count(*) from \"WalletTransaction\" where \"idempotencyKey\"='cashback:$O1'")" 0) "old order got cashback"
R=$(req -X POST $WS/jobs/referral/run -H "$A"); req -X POST $WS/jobs/referral/run -H "$A" >/dev/null
check "77 referral rewards after the first delivered order: referrer ₹100, new customer ₹50, once each" $([ "$(q "select string_agg(\"amountPaise\"::text,',' order by \"idempotencyKey\") from \"WalletTransaction\" where \"idempotencyKey\" in ('referral:$CUSTREF:referee','referral:$CUSTREF:referrer')")" = "5000,10000" ] && echo 0 || echo 1) "$(body "$R") $(q "select \"idempotencyKey\",\"amountPaise\" from \"WalletTransaction\" where \"idempotencyKey\" like 'referral:$CUSTREF%'")"
R=$(req $API/wallet/me -H "$CA"); check "78 referrer's wallet page shows 1 invite and ₹100 earned" $([ "$(body "$R" | json referral.invited)" = 1 ] && [ "$(body "$R" | json referral.earnedPaise)" = 10000 ] && echo 0 || echo 1) "$(body "$R" | json referral)"
q "update \"BirthdayGiftConfig\" set enabled=false" >/dev/null
q "update \"Customer\" set \"dateOfBirth\"=(now() + make_interval(days => coalesce((select \"daysBeforeBirthday\" from \"BirthdayGiftConfig\" limit 1),0)) - interval '30 years')::date where id='$CUSTREF'" >/dev/null
R=$(req -X POST $API/admin/birthday/trigger-scan -H "$A"); req -X POST $API/admin/birthday/trigger-scan -H "$A" >/dev/null
for _ in $(seq 1 30); do [ "$(q "select count(*) from \"WalletTransaction\" where \"idempotencyKey\"='birthday:$CUSTREF:'||extract(year from now())::int")" -ge 1 ] && break; sleep 1; done; sleep 2
check "79 birthday credit (wallet option) replaces the gift message: ₹100 promo with 30-day expiry, once a year" $([ "$(q "select count(*) from \"WalletTransaction\" where \"idempotencyKey\"='birthday:$CUSTREF:'||extract(year from now())::int and \"amountPaise\"=10000 and \"expiresAt\" > now() + interval '29 days'")" = 1 ] && [ "$(q "select count(*) from \"BirthdayGiftOrder\" where \"customerId\"='$CUSTREF'")" = 0 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req "$API/wallet/me/transactions?bucket=PROMO&direction=CREDIT" -H "$C")
check "80 customer history filters (promo credits only): cashback + referral + birthday" $([ "$(body "$R" | json meta.total)" = 3 ] && body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];assert all(x['bucket']=='PROMO' and x['amountPaise']>0 for x in d) and 'idempotencyKey' not in d[0]" 2>/dev/null && echo 0 || echo 1) "$(body "$R" | head -c 300)"

# ── 11. dashboard, CSV, reconciliation ─────────────────────────────────────────────────────────────────────────────────
R=$(req $WS/dashboard -H "$A")
check "81 dashboard liability = sum of all wallet balances; top-ups, cashback, expired, refunds reported" $([ "$(body "$R" | json liability.totalPaise)" = "$(q "select coalesce(sum(\"cashBalancePaise\"+\"promoBalancePaise\"),0) from \"Wallet\"")" ] && [ "$(body "$R" | json period.topupsPaise)" -ge 70000 ] && [ "$(body "$R" | json period.cashbackPaise)" -ge 3000 ] && [ "$(body "$R" | json period.expiredPaise)" -ge 5000 ] && [ "$(body "$R" | json period.refundsPaise)" -ge 74800 ] && echo 0 || echo 1) "$(body "$R" | json liability) $(body "$R" | json period)"
q "update \"WalletTransaction\" set note='=HYPERLINK(\"http://evil\")' where \"idempotencyKey\"='cashback:$OREF'" >/dev/null
curl -s -D "$SCR/h" -o "$SCR/csv" "$WS/export.csv?customerId=$CUSTREF" -H "$A"
check "82 CSV export: header, one row per ledger entry, rupees, formula cells neutralised" $(grep -qi "text/csv" "$SCR/h" && head -1 "$SCR/csv" | grep -q "^createdAt,customerId,email,type" && [ "$(($(wc -l < "$SCR/csv") - 1))" = "$(q "select count(*) from \"WalletTransaction\" t join \"Wallet\" w on w.id=t.\"walletId\" where w.\"customerId\"='$CUSTREF'")" ] && grep -q ",30.00," "$SCR/csv" && grep -q "\"'=HYPERLINK" "$SCR/csv" && echo 0 || echo 1) "$(head -3 "$SCR/csv")"
check "83 global reconciliation: every wallet matches its ledger" $(ok "$(recon)" True) "$(req $WS/reconcile -H "$A" | sed '$d' | head -c 400)"
q "update \"Wallet\" set \"promoBalancePaise\"=\"promoBalancePaise\"+1 where \"customerId\"='$CUSTREF'" >/dev/null
check "84 reconciliation catches a balance edited outside the ledger" $(ok "$(recon)" False) "not detected"
q "update \"Wallet\" set \"promoBalancePaise\"=\"promoBalancePaise\"-1 where \"customerId\"='$CUSTREF'" >/dev/null
check "85 ...and is clean again once fixed" $(ok "$(recon)" True) "still broken"

# ── 12. refund destination ORIGINAL (the default on deploy) still uses the gateway ─────────────────────────────────────
wset "{\"config\":$(CFG ORIGINAL)}" >/dev/null
C="$CA"; CUST=$CUSTA; cart
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"PREPAID\",\"useWallet\":true,\"walletMaxPaise\":10000}"); O2=$(body "$R" | json orderId); ON2=$(body "$R" | json orderNumber)
R=$(req -X POST $API/payments/create-order -H "$C" -H "$H" -d "{\"orderId\":\"$O2\"}"); GO2=$(body "$R" | json gatewayOrderId)
req -X POST $API/payments/verify-gateway -H "$C" -H "$H" -d "{\"orderId\":\"$O2\",\"gatewayOrderId\":\"$GO2\"}" >/dev/null
B2=$(bal); req -X POST $API/orders/$ON2/cancel -H "$C" >/dev/null
check "86 destination ORIGINAL: cancel returns only the ₹100 wallet part to the wallet and flags ₹648 for a gateway refund" $([ "$(q "select coalesce(metadata->>'refundRequired','false') from \"Order\" where id='$O2'")" = true ] && [ "$(q "select coalesce(sum(\"amountPaise\"),0) from \"WalletTransaction\" where \"referenceId\"='$O2' and type='CREDIT_REFUND'")" = 10000 ] && echo 0 || echo 1) "before=$B2 after=$(bal) $(q "select metadata from \"Order\" where id='$O2'")"
curl -s "$MOCK/__reset" >/dev/null
R=$(req -X POST $API/admin/payments/$O2/refund -H "$A" -H "$H" -d '{"amount":648,"reason":"customer cancelled"}')
check "87 admin refund (default destination) goes to Cashfree for ₹648" $([ "$(code "$R")" = 201 ] && python3 -c "import sys;sys.exit(0 if abs(float('$(mlast 'cashfree.*/refunds$' json.refund_amount)' or 0)-648)<0.001 else 1)" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
check "88 final: every wallet reconciles" $(ok "$(recon)" True) "$(req $WS/reconcile -H "$A" | sed '$d' | head -c 300)"

# ── 13. staff-only audience (live testing) ───────────────────────────────────────────────────────────────────────────────
cfgx() { # $1 audience  $2 unpaidRelease.enabled (True|False)  $3 afterMinutes  $4 refunds destination
  CFG "${4:-WALLET}" true | python3 -c "import sys,json;d=json.load(sys.stdin);d.setdefault('access',{})['audience']='$1';d.setdefault('unpaidRelease',{}).update(enabled=$2,afterMinutes=$3);print(json.dumps(d))"; }
paid_order() { # [useWallet true|false] → O (order id) ON (number); online payment verified through the mock gateway
  cart; R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"PREPAID\"${1:+,\"useWallet\":$1}}"); O=$(body "$R" | json orderId); ON=$(body "$R" | json orderNumber)
  R=$(req -X POST $API/payments/create-order -H "$C" -H "$H" -d "{\"orderId\":\"$O\"}"); GO=$(body "$R" | json gatewayOrderId)
  req -X POST $API/payments/verify-gateway -H "$C" -H "$H" -d "{\"orderId\":\"$O\",\"gatewayOrderId\":\"$GO\"}" >/dev/null; }
reg staff; CS="$C"; CUSTS=$CUST
STAFFMAIL="wt-staff-$N@example.com"
q "update \"Customer\" set email='$STAFFMAIL' where id='$CUSTS'; insert into \"AdminUser\"(id,email,\"passwordHash\",\"firstName\",\"lastName\",role,\"updatedAt\") values ('wt_staff_$N','$STAFFMAIL','x','Wal','Staff','MANAGER',now())" >/dev/null
reg nonstaff; CN="$C"; CUSTN=$CUST
for c in $CUSTS $CUSTN; do req -X POST $API/admin/customers/$c/wallet/adjust -H "$A" -H "$H" -d '{"direction":"CREDIT","bucket":"CASH","amountPaise":50000,"reason":"audience test"}' >/dev/null; done
curl -s "$MOCK/__set?paid=1" >/dev/null
R=$(wset "{\"config\":$(cfgx STAFF True 60)}")
check "89 audience set to staff-only (saved, audit-logged)" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json config.access.audience)" = STAFF ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R1=$(req $API/wallet/me -H "$CN"); R2=$(req $API/wallet/me -H "$CS")
check "90 staff-only: a normal customer sees the wallet as off; the staff account sees it" $([ "$(body "$R1" | json enabled)" = False ] && [ "$(body "$R1" | json topup.enabled)" = False ] && [ "$(body "$R2" | json enabled)" = True ] && echo 0 || echo 1) "$(body "$R1" | head -c 120) | $(body "$R2" | head -c 120)"
C="$CN"; CUST=$CUSTN; cart; RQ=$(req -X POST $API/orders/quote -H "$H" -H "$C" -d "{\"shippingAddress\":$ADDR,\"useWallet\":true}")
C="$CS"; CUST=$CUSTS; cart; RS=$(req -X POST $API/orders/quote -H "$H" -H "$C" -d "{\"shippingAddress\":$ADDR,\"useWallet\":true}")
check "91 staff-only quote: normal customer gets no wallet block and the normal ₹748; staff gets a usable wallet" $([ "$(body "$RQ" | json wallet)" = "" ] && [ "$(body "$RQ" | json breakdown.totalPaise)" = 74800 ] && [ "$(body "$RS" | json wallet.usable)" = True ] && echo 0 || echo 1) "$(body "$RQ" | json wallet) | $(body "$RS" | json wallet.usable)"
C="$CN"; CUST=$CUSTN; cart
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"PREPAID\",\"useWallet\":true}"); R3=$(req -X POST $API/wallet/me/topups -H "$C" -H "$H" -d '{"amountPaise":50000}')
check "92 staff-only: a normal customer can't spend the wallet or add money (409 / 409), balance untouched" $([ "$(code "$R")" = 409 ] && [ "$(code "$R3")" = 409 ] && [ "$(bal $CUSTN)" = "50000|0" ] && echo 0 || echo 1) "$(code "$R") $(code "$R3") $(bal $CUSTN)"
C="$CS"; CUST=$CUSTS; cart
R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"PREPAID\",\"useWallet\":true}"); R3=$(req -X POST $API/wallet/me/topups -H "$C" -H "$H" -d '{"amountPaise":50000}')
check "93 staff-only: the staff account can top up (201) and pay with the wallet (201: ₹500 from the wallet)" $([ "$(code "$R")" = 201 ] && [ "$(code "$R3")" = 201 ] && [ "$(q "select \"walletPaise\" from \"Order\" where id='$(body "$R" | json orderId)'")" = 50000 ] && echo 0 || echo 1) "$(code "$R") $(code "$R3") $(body "$R" | head -c 150)"
OSTAFF=$(body "$R" | json orderId)
R=$(wset "{\"config\":$(cfgx STAFF True 60 WALLET)}")   # refunds → wallet, but only for staff while in test mode
C="$CN"; CUST=$CUSTN; paid_order; ONS=$O; req -X POST $API/orders/$ON/cancel -H "$C" >/dev/null
C="$CS"; CUST=$CUSTS; paid_order; OSS=$O; req -X POST $API/orders/$ON/cancel -H "$C" >/dev/null
check "94 refund-to-wallet applies to staff only in test mode: normal customer's online refund stays with the gateway (flagged), staff's goes to the wallet" $([ "$(q "select coalesce(metadata->>'refundRequired','false') from \"Order\" where id='$ONS'")" = true ] && [ "$(q "select count(*) from \"WalletTransaction\" where \"referenceId\"='$ONS' and type='CREDIT_REFUND'")" = 0 ] && [ "$(q "select coalesce(sum(\"amountPaise\"),0) from \"WalletTransaction\" where \"referenceId\"='$OSS' and type='CREDIT_REFUND'")" = 74800 ] && echo 0 || echo 1) "$(q "select metadata from \"Order\" where id='$ONS'")"
CBX=$(cfgx STAFF True 60 | python3 -c "import sys,json;d=json.load(sys.stdin);d['cashback'].update(enabled=True,percentBp=500);print(json.dumps(d))")
T1=$(wset "{\"config\":$CBX}" | sed '$d' | json config.cashback.startsAt); sleep 1.2
T2=$(wset "{\"config\":$(echo "$CBX" | python3 -c "import sys,json;d=json.load(sys.stdin);d['access']['audience']='EVERYONE';print(json.dumps(d))")}" | sed '$d' | json config.cashback.startsAt)
check "95 widening the audience (staff → everyone) restarts the cashback clock so test orders don't pay out" $([ -n "$T1" ] && [ -n "$T2" ] && [[ "$T2" > "$T1" ]] && echo 0 || echo 1) "$T1 -> $T2"
R1=$(req $API/wallet/me -H "$CN")
check "96 once set to everyone, the normal customer sees the wallet again" $(ok "$(body "$R1" | json enabled)" True) "$(body "$R1" | head -c 150)"

# ── 14. abandoned online orders release wallet money ──────────────────────────────────────────────────────────────────────
wset "{\"config\":$(cfgx EVERYONE True 15)}" >/dev/null
reg rel; CRL="$C"; CUSTR=$CUST
req -X POST $API/admin/customers/$CUSTR/wallet/adjust -H "$A" -H "$H" -d '{"direction":"CREDIT","bucket":"CASH","amountPaise":100000,"reason":"release test"}' >/dev/null
req -X POST $API/admin/customers/$CUSTR/wallet/adjust -H "$A" -H "$H" -d '{"direction":"CREDIT","bucket":"PROMO","amountPaise":5000,"reason":"release test promo"}' >/dev/null
mkpend() { cart; R=$(req -X POST $API/orders -H "$C" -H "$H" -d "{\"shippingAddress\":$ADDR,\"paymentMethod\":\"$1\",\"useWallet\":true,\"walletMaxPaise\":20000}"); body "$R" | json orderId; }
old() { q "update \"Order\" set \"createdAt\"=now() - interval '3 hours' where id='$1'" >/dev/null; }
C="$CRL"; CUST=$CUSTR
OA=$(mkpend PREPAID); old $OA          # abandoned: unpaid online order holding ₹200 of wallet money
OB=$(mkpend PREPAID)                   # young: still being paid
OD=$(mkpend COD); old $OD              # COD isn't an "unpaid online order"
OC=$(mkpend PREPAID); req -X POST $API/payments/create-order -H "$C" -H "$H" -d "{\"orderId\":\"$OC\"}" >/dev/null; GOC=$(q "select \"providerOrderId\" from \"Payment\" where \"orderId\"='$OC' order by \"createdAt\" desc limit 1")
req -X POST $API/payments/verify-gateway -H "$C" -H "$H" -d "{\"orderId\":\"$OC\",\"gatewayOrderId\":\"$GOC\"}" >/dev/null; old $OC   # old but PAID
OF=$(mkpend PREPAID); old $OF; q "update \"Payment\" set status='CAPTURED' where \"orderId\"='$OF'" >/dev/null   # a payment landed, status not yet synced
BEFORE=$(bal $CUSTR)
check "97 fixture: 5 orders each hold wallet money (₹200 each) and the wallet shows it spent" $([ "$(q "select count(*) from \"Order\" where id in ('$OA','$OB','$OC','$OD','$OF') and \"walletPaise\"=20000")" = 5 ] && echo 0 || echo 1) "$(bal $CUSTR)"
R=$(req -X POST $WS/jobs/release-unpaid/run -H "$A")
check "98 release job: only the old, unpaid online order is cancelled and its ₹200 comes back (cash + promo restored)" $([ "$(q "select status from \"Order\" where id='$OA'")" = CANCELLED ] && [ "$(q "select coalesce(sum(\"amountPaise\"),0) from \"WalletTransaction\" where \"referenceId\"='$OA' and type='CREDIT_REFUND'")" = 20000 ] && [ "$(body "$R" | json released)" -ge 1 ] && echo 0 || echo 1) "$(body "$R") $(q "select status from \"Order\" where id='$OA'")"   # (-ge: leftovers from earlier runs on a reused DB are released too)
check "99 the others are untouched: young online, paid online, COD, and the one with a captured payment" $([ "$(q "select string_agg(status::text,',' order by id) from \"Order\" where id in ('$OB','$OC','$OD','$OF') and status in ('PENDING','CONFIRMED')")" != "" ] && [ "$(q "select count(*) from \"Order\" where id in ('$OB','$OC','$OD','$OF') and status='CANCELLED'")" = 0 ] && echo 0 || echo 1) "$(q "select id,status,\"paymentStatus\" from \"Order\" where id in ('$OB','$OC','$OD','$OF')" | tr '\n' ' ')"
check "100 the cancel is explained in the order history" $([ "$(q "select count(*) from \"OrderStatusHistory\" where \"orderId\"='$OA' and note like 'Not paid within 15 minutes%'")" = 1 ] && echo 0 || echo 1) "$(q "select note from \"OrderStatusHistory\" where \"orderId\"='$OA'" | tr '\n' ' ')"
R=$(req -X POST $WS/jobs/release-unpaid/run -H "$A")
check "101 running the job again releases nothing and adds no ledger rows (idempotent)" $([ "$(body "$R" | json released)" = 0 ] && [ "$(q "select count(*) from \"WalletTransaction\" where \"referenceId\"='$OA' and type='CREDIT_REFUND'")" -le 2 ] && echo 0 || echo 1) "$(body "$R")"
OE=$(mkpend PREPAID); old $OE
wset "{\"config\":$(cfgx EVERYONE False 15)}" >/dev/null; R=$(req -X POST $WS/jobs/release-unpaid/run -H "$A")
check "102 with the release switched off the job does nothing (an aged unpaid order stays)" $([ "$(body "$R" | json skipped)" = True ] && [ "$(q "select status from \"Order\" where id='$OE'")" = PENDING ] && echo 0 || echo 1) "$(body "$R")"
wset "{\"config\":$(cfgx EVERYONE True 120)}" >/dev/null; R=$(req -X POST $WS/jobs/release-unpaid/run -H "$A")
check "103 the time limit is configurable: at 120 minutes a 3-hour-old order is released, a 90-minute-old one is not" $([ "$(q "select status from \"Order\" where id='$OE'")" = CANCELLED ] && echo 0 || echo 1) "$(body "$R")"
OG=$(mkpend PREPAID); q "update \"Order\" set \"createdAt\"=now() - interval '90 minutes' where id='$OG'" >/dev/null; req -X POST $WS/jobs/release-unpaid/run -H "$A" >/dev/null
check "104 ...the 90-minute-old order is still waiting under a 120-minute limit" $(ok "$(q "select status from \"Order\" where id='$OG'")" PENDING) "$(q "select status from \"Order\" where id='$OG'")"
R=$(wset '{"config":{"unpaidRelease":{"enabled":true,"afterMinutes":5}}}'); check "105 a release time under 15 minutes is rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
check "106 ledger reconciles for the release customer and globally after all of it" $([ "$(ledger_ok $CUSTR)" = t ] && [ "$(recon)" = True ] && echo 0 || echo 1) "$(ledger_ok $CUSTR) $(req $WS/reconcile -H "$A" | sed '$d' | head -c 300)"

echo
echo "Passed: $PASS  Failed: $FAIL"
[ "$FAIL" = 0 ]
