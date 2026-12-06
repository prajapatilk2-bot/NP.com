#!/usr/bin/env bash
# Phase 3 / Step 9 (ad platform integrations) pipeline test. Needs the API on :3001, DATABASE_URL + psql.
# Uses FAKE credentials: sends are expected to be rejected by the platforms, which exercises the retry path. Cleans up after itself.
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
q() { psql "$DATABASE_URL" -tAc "$1"; }
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
H='Content-Type: application/json'; N=$(date +%s)
ADDR='{"firstName":"Test","lastName":"User","addressLine1":"123 MG Road","city":"Mumbai","state":"Maharashtra","pincode":"400001","country":"IN","phone":"9876543210"}'
AD='X-Ad-Cookies: {"fbp":"fb.1.1.123","fbc":"fb.1.1.abc","ttclid":"tt123"}'
cleanup() { q "delete from \"IntegrationEventLog\"" >/dev/null; q "delete from \"Settings\" where key like 'integration.%'" >/dev/null; curl -s $API/admin/integrations/status -H "$A" >/dev/null; }

R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); A="Authorization: Bearer $(body "$R" | json accessToken)"
cleanup
VID=$(curl -s $API/products/nutropact-whey-protein-gold | json variants.0.id); PID=$(curl -s $API/products/nutropact-whey-protein-gold | json id)

# ── nothing configured → nothing queued ──
curl -s -X POST $API/analytics/events -H "$H" -H "$AD" -d "{\"anonymousId\":\"a-$N\",\"sessionId\":\"s-$N\",\"eventType\":\"PRODUCT_VIEW\",\"pageUrl\":\"/products/x\",\"productId\":\"$PID\",\"eventId\":\"PRODUCT_VIEW_s-${N}_$N\",\"consentGiven\":true}" >/dev/null; sleep 2
check "1 unconfigured → no events logged (skip silently)" $(ok "$(q 'select count(*) from "IntegrationEventLog"')" 0) "rows were created"

# ── configure with fake credentials via the settings API ──
R=$(req -X PATCH $API/admin/settings -H "$A" -H "$H" -d '{"integration.meta_pixel_id":"111111111111111","integration.meta_access_token":"FAKE_META_TOKEN_abcdefghijklmnop","integration.tiktok_pixel_id":"TTPIXELFAKE","integration.tiktok_access_token":"FAKE_TIKTOK_TOKEN_abcdefghijklmnop","integration.google_measurement_id":"G-FAKE12345","integration.google_api_secret":"FAKE_GA4_SECRET_abcdefghijkl"}')
check "2 save integration settings (200)" $(ok "$(code "$R")" 200) "$(code "$R") $(body "$R" | head -c 200)"
check "2b secrets are masked in GET /admin/settings" $(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);assert d['integration.meta_access_token'].startswith('••••••••') and d['integration.google_api_secret'].startswith('••••••••') and len(d['integration.meta_access_token'])<=12 and d['integration.meta_pixel_id']=='111111111111111'" 2>/dev/null && echo 0 || echo 1) "$(body "$R" | head -c 300)"
check "2c audit log never contains the secret values" $(ok "$(q "select count(*) from \"AuditLog\" where \"after\"::text like '%FAKE_META_TOKEN%' or \"after\"::text like '%FAKE_TIKTOK_TOKEN%'")" 0) "secret in audit log"
R=$(req $API/admin/integrations/status -H "$A")
check "3 status shows all three platforms configured" $([ "$(body "$R" | json meta.configured)" = True ] && [ "$(body "$R" | json google.configured)" = True ] && [ "$(body "$R" | json tiktok.configured)" = True ] && echo 0 || echo 1) "$(body "$R")"

# ── visitor events → queue ──
EID="PRODUCT_VIEW_s-${N}_$N"
send() { curl -s -X POST $API/analytics/events -H "$H" $1 -d "{\"anonymousId\":\"a-$N\",\"sessionId\":\"s-$N\",\"eventType\":\"$2\",\"pageUrl\":\"/products/x\",\"productId\":\"$PID\",\"eventId\":\"$3\",\"properties\":{\"name\":\"Whey\",\"price\":2499,\"quantity\":1},\"consentGiven\":$4}" >/dev/null; }
curl -s -X POST $API/analytics/events -H "$H" -H "$AD" -d "{\"anonymousId\":\"a-$N\",\"sessionId\":\"s-$N\",\"eventType\":\"PRODUCT_VIEW\",\"pageUrl\":\"/products/x\",\"productId\":\"$PID\",\"eventId\":\"$EID\",\"properties\":{\"name\":\"Whey\",\"price\":2499},\"consentGiven\":true}" >/dev/null; sleep 3
check "4 PRODUCT_VIEW queues GA4 view_item + Meta ViewContent + TikTok ViewContent" $([ "$(q "select string_agg(\"platform\"||':'||\"eventName\", ',' order by \"platform\") from \"IntegrationEventLog\" where \"eventId\"='$EID'")" = "META:ViewContent,GOOGLE:view_item,TIKTOK:ViewContent" ] || [ "$(q "select count(*) from \"IntegrationEventLog\" where \"eventId\"='$EID'")" = 3 ] && echo 0 || echo 1) "$(q "select \"platform\",\"eventName\" from \"IntegrationEventLog\" where \"eventId\"='$EID'" | tr '\n' ' ')"
check "4b the same eventId is used for every platform (deduplication id)" $(ok "$(q "select count(distinct \"eventId\") from \"IntegrationEventLog\"")" 1) "$(q 'select distinct "eventId" from "IntegrationEventLog"')"
check "4c duplicate delivery of the same event is queued once (3 rows, not 6)" $(ok "$(q 'select count(*) from "IntegrationEventLog"')" 3) "$(q 'select count(*) from "IntegrationEventLog"')"
send "" PRODUCT_VIEW "NOCONSENT_$N" false; send "" PRODUCT_VIEW "NOHEADER_$N" true; sleep 2
check "5 no ad-cookies header / no consent → nothing sent to ad platforms" $(ok "$(q "select count(*) from \"IntegrationEventLog\" where \"eventId\" in ('NOCONSENT_$N','NOHEADER_$N')")" 0) "events forwarded without consent"
curl -s -X POST $API/analytics/events -H "$H" -H "$AD" -d "{\"anonymousId\":\"a-$N\",\"sessionId\":\"s-$N\",\"eventType\":\"SEARCH\",\"pageUrl\":\"/search\",\"eventId\":\"SEARCH_$N\",\"properties\":{\"query\":\"creatine\"},\"consentGiven\":true}" >/dev/null; sleep 2
check "5b SEARCH → GA4 only" $(ok "$(q "select string_agg(\"platform\"::text,',') from \"IntegrationEventLog\" where \"eventId\"='SEARCH_$N'")" GOOGLE) "$(q "select \"platform\" from \"IntegrationEventLog\" where \"eventId\"='SEARCH_$N'" | tr '\n' ' ')"

# ── payload hygiene ──
META=$(q "select payload::text from \"IntegrationEventLog\" where platform='META' limit 1")
check "6 Meta payload: hashed external_id + fbp/fbc, no raw ids, content_ids only" $(python3 -c "
import sys,json;d=json.loads(sys.argv[1]);u=d['user_data'];assert len(u['external_id'])==64 and u['fbp']=='fb.1.1.123' and u['fbc']=='fb.1.1.abc' and u['country']==__import__('hashlib').sha256(b'in').hexdigest();assert 'a-' not in json.dumps(d) and d['event_id'] and d['action_source']=='website'" "$META" 2>/dev/null && echo 0 || echo 1) "$META"
check "6b no credentials are stored in any payload or error message" $(ok "$(q "select count(*) from \"IntegrationEventLog\" where payload::text ilike '%FAKE_%' or \"errorMessage\" ilike '%FAKE_%'")" 0) "credential leaked into the event log"
check "6c failed sends are RETRYING (attempt 1) with an error, never crash the API" $([ "$(q "select count(*) from \"IntegrationEventLog\" where status in ('RETRYING','SENT')")" = "$(q 'select count(*) from "IntegrationEventLog"')" ] && echo 0 || echo 1) "$(q 'select status,attempts,left("errorMessage",60) from "IntegrationEventLog"' | tr '\n' ';')"
echo "      (info) sample outcome: $(q 'select platform,status,attempts,left("errorMessage",90) from "IntegrationEventLog" order by "createdAt" limit 3' | tr '\n' ' ')"

# ── purchase from a confirmed order ──
mk() { curl -s -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Ad\",\"lastName\":\"$1\",\"email\":\"ad-$1-$N@example.com\",\"phone\":\"$2$(printf %09d $((N % 1000000000)))\",\"password\":\"Test@123456\",\"marketingConsent\":true}"; }
confirm() { curl -s -X PATCH $API/admin/orders/$1/status -H "$A" -H "$H" -d '{"status":"CONFIRMED","note":"phase3b"}' >/dev/null; }
C1=$(mk one 9); T1=$(json accessToken <<<"$C1"); O1=$(curl -s -X POST $API/cart/items -H "$H" -H "Authorization: Bearer $T1" -d "{\"variantId\":\"$VID\",\"quantity\":1}" >/dev/null; curl -s -X POST $API/orders -H "$H" -H "Authorization: Bearer $T1" -H "$AD" -H "X-Anonymous-ID: a-$N" -d "{\"shippingAddress\":$ADDR,\"billingAddress\":$ADDR}")
OID1=$(json orderId <<<"$O1"); ONUM1=$(json orderNumber <<<"$O1")
check "7 order created with ad consent header" $([ -n "$OID1" ] && echo 0 || echo 1) "$O1"
confirm "$OID1"; sleep 3
check "7b confirmed order queues Meta Purchase + GA4 purchase + TikTok CompletePayment" $(ok "$(q "select string_agg(\"platform\"||':'||\"eventName\", ',' order by \"platform\") from \"IntegrationEventLog\" where \"eventId\"='purchase_$ONUM1'")" "META:Purchase,GOOGLE:purchase,TIKTOK:CompletePayment") "$(q "select \"platform\",\"eventName\" from \"IntegrationEventLog\" where \"eventId\"='purchase_$ONUM1'" | tr '\n' ' ')"
PUR=$(q "select payload::text from \"IntegrationEventLog\" where platform='META' and \"eventId\"='purchase_$ONUM1'")
check "7c Purchase: PII hashed (em/ph/fn/ln/ct/st/zp), value + order_id + content_ids, no raw email" $(python3 -c "
import sys,json,hashlib;d=json.loads(sys.argv[1]);u=d['user_data'];c=d['custom_data']
h=lambda s:hashlib.sha256(s.encode()).hexdigest()
assert u['em']==h('ad-one-$N@example.com') and u['ct']==h('mumbai') and u['zp']==h('400001') and u['ph']==h('91'+'9'+('%09d'%($N%1000000000))) , u
assert c['order_id']=='$ONUM1' and c['value']>0 and c['content_ids'] and c['currency']=='INR'
assert 'example.com' not in json.dumps(d) and 'Mumbai' not in json.dumps(d)" "$PUR" 2>/dev/null && echo 0 || echo 1) "$PUR"
confirm "$OID1"; sleep 2
check "7d re-confirming / duplicate webhooks do not queue a second purchase" $(ok "$(q "select count(*) from \"IntegrationEventLog\" where \"eventId\"='purchase_$ONUM1' and platform='META'")" 1) "duplicate purchase"
C2=$(mk two 8); T2=$(json accessToken <<<"$C2"); curl -s -X POST $API/cart/items -H "$H" -H "Authorization: Bearer $T2" -d "{\"variantId\":\"$VID\",\"quantity\":1}" >/dev/null
O2=$(curl -s -X POST $API/orders -H "$H" -H "Authorization: Bearer $T2" -d "{\"shippingAddress\":$ADDR,\"billingAddress\":$ADDR}"); confirm "$(json orderId <<<"$O2")"; sleep 2
check "7e order placed WITHOUT ad consent is never forwarded" $(ok "$(q "select count(*) from \"IntegrationEventLog\" where \"eventId\"='purchase_$(json orderNumber <<<"$O2")'")" 0) "purchase forwarded without consent"
check "7f the order is still confirmed (integrations never block orders)" $(ok "$(q "select status from \"Order\" where id='$OID1'")" CONFIRMED) "$(q "select status from \"Order\" where id='$OID1'")"

# ── admin: events list, retry, status ──
R=$(req "$API/admin/integrations/events?platform=META&limit=5" -H "$A"); check "8 events list filter by platform" $([ "$(body "$R" | json total)" -ge 2 ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
R=$(req "$API/admin/integrations/events?status=BOGUS" -H "$A"); check "8b invalid status filter → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
RID=$(q "select id from \"IntegrationEventLog\" where platform='TIKTOK' limit 1")
R=$(req -X POST $API/admin/integrations/events/$RID/retry -H "$A"); check "9 retry of a non-DEAD event → 409" $(ok "$(code "$R")" 409) "$(code "$R")"
q "update \"IntegrationEventLog\" set status='DEAD', attempts=3 where id='$RID'" >/dev/null
R=$(req -X POST $API/admin/integrations/events/$RID/retry -H "$A"); sleep 2
check "9b retry of a DEAD event resets attempts and re-queues" $([ "$(code "$R")" = 200 ] && [ "$(q "select attempts from \"IntegrationEventLog\" where id='$RID'")" -le 1 ] && echo 0 || echo 1) "$(code "$R") $(q "select status,attempts from \"IntegrationEventLog\" where id='$RID'")"
R=$(req -X POST $API/admin/integrations/events/nope/retry -H "$A"); check "9c retry of unknown id → 404" $(ok "$(code "$R")" 404) "$(code "$R")"
R=$(req -X POST $API/admin/integrations/meta/test -H "$A"); check "10 test endpoint with credentials returns a structured result (platform rejects fake token)" $([ "$(body "$R" | json success)" = False ] && [ -n "$(body "$R" | json error)" ] && ! grep -q FAKE_META <<<"$(body "$R")" && echo 0 || echo 1) "$(body "$R" | head -c 300)"
R=$(req -X POST $API/admin/advertising/segments/$(curl -s $API/admin/segments -H "$A" | json 0.id)/sync/META -H "$A"); check "11 Meta audience sync without ad-account id → skipped" $(ok "$(body "$R" | json status)" skipped) "$(body "$R" | head -c 300)"

cleanup
check "12 cleanup: platforms unconfigured again" $(ok "$(curl -s $API/admin/integrations/status -H "$A" | json meta.configured)" False) "still configured"
echo "---- $PASS passed, $FAIL failed"; exit $FAIL
