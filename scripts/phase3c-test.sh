#!/usr/bin/env bash
# Phase 3 / Step 10 (consent, WhatsApp, automation engine) test. Needs the API on :3001 (with Redis), DATABASE_URL + psql + redis-cli.
# Uses FAKE WhatsApp credentials: Meta rejects/blocks the sends, which exercises the FAILED path. Cleans up after itself.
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
H='Content-Type: application/json'; N=$(date +%s); ANON="t3c-anon-$N-abcdef"
cleanup() {
  q "delete from \"WorkflowDefinition\" where name like 'T3C %'" >/dev/null
  q "delete from \"WhatsAppMessage\" where \"customerId\" in (select id from \"Customer\" where email like 't3c-%@example.com')" >/dev/null
  q "delete from \"WhatsAppMessage\" where \"metaMessageId\" like 't3c-%'" >/dev/null
  q "delete from \"ConsentRecord\" where \"anonymousId\" like 't3c-anon-%' or \"customerId\" in (select id from \"Customer\" where email like 't3c-%@example.com')" >/dev/null
  q "delete from \"Customer\" where email like 't3c-%@example.com'" >/dev/null
  q "delete from \"CustomerSegment\" where name like 'T3C %'" >/dev/null
  q "delete from \"Settings\" where key like 'whatsapp.%'" >/dev/null
  # the API caches WhatsApp settings for 30s; a settings write invalidates that cache (the row it creates is removed again right after)
  curl -s -o /dev/null -X PATCH $API/admin/settings -H "$A" -H "$H" -d '{"whatsapp.business_account_id":"t3c-cleanup"}'
  q "delete from \"Settings\" where key like 'whatsapp.%'" >/dev/null
}
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); A="Authorization: Bearer $(body "$R" | json accessToken)"
cleanup

# ── consent ─────────────────────────────────────────────────────────────────
R=$(req -X POST $API/consent/record -H "$H" -H "X-Anonymous-ID: $ANON" -d '{"analytics":true,"marketingEmail":false,"whatsappMarketing":false,"source":"banner"}')
check "1 POST /consent/record without auth → 201" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R")"
check "2 banner consent stored as ConsentRecord (ANALYTICS granted)" $(ok "$(q "select count(*) from \"ConsentRecord\" where \"anonymousId\"='$ANON' and type='ANALYTICS' and granted")" 1) "$(q "select type,granted from \"ConsentRecord\" where \"anonymousId\"='$ANON'")"
R=$(req -X POST $API/consent/record -H "$H" -H "X-Anonymous-ID: $ANON" -d '{"whatsappMarketing":true,"source":"banner"}')
check "3 the cookie banner can never grant WhatsApp marketing" $(ok "$(q "select count(*) from \"ConsentRecord\" where \"anonymousId\"='$ANON' and type='WHATSAPP_MARKETING'")" 0) "banner granted whatsapp"
R=$(req -X POST $API/consent/record -H "$H" -d '{"analytics":true,"source":"nonsense"}'); check "4 invalid source → 400" $(ok "$(code "$R")" 400) "$(code "$R")"

PH="9$(printf %09d $((N % 1000000000)))"
R=$(req -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Tee\",\"lastName\":\"ThreeC\",\"email\":\"t3c-a-$N@example.com\",\"phone\":\"$PH\",\"password\":\"Test@123456\"}"); CT=$(body "$R" | json accessToken); CID=$(body "$R" | json user.id); C="Authorization: Bearer $CT"
check "5 customer registers" $([ -n "$CID" ] && echo 0 || echo 1) "$(code "$R")"
R=$(req -X POST $API/consent/record -H "$H" -H "$C" -d '{"whatsappMarketing":true,"source":"checkout"}'); check "6 checkout opt-in → 201" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R")"
check "7 opt-in ConsentRecord is tied to the customer" $(ok "$(q "select count(*) from \"ConsentRecord\" where \"customerId\"='$CID' and type='WHATSAPP_MARKETING' and granted and source='checkout'")" 1) "no record"
R=$(req $API/consent/status -H "$C"); check "8 GET /consent/status reflects opt-in" $(ok "$(body "$R" | json whatsappMarketing)" True) "$(body "$R")"
R=$(req $API/admin/customers/$CID -H "$A"); check "9 admin customer detail shows WhatsApp opt-in" $(ok "$(body "$R" | json whatsappOptIn.optedIn)" True) "$(body "$R" | head -c 200)"

# ── WhatsApp (not configured) ────────────────────────────────────────────────
R=$(req $API/admin/whatsapp/status -H "$A"); check "10 /admin/whatsapp/status → configured:false" $(ok "$(body "$R" | json configured)" False) "$(body "$R")"
R=$(req -X POST $API/admin/whatsapp/test -H "$A" -H "$H" -d '{"phone":"9876543210","templateName":"order_confirmation"}'); check "11 test send when unconfigured → Not configured" $(ok "$(body "$R" | json error)" "Not configured") "$(body "$R")"
R=$(req "$API/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc"); check "12 webhook verify with wrong token → 403" $(ok "$(code "$R")" 403) "$(code "$R")"
R=$(req -X POST $API/whatsapp/webhook -H "$H" -d '{"entry":[]}'); check "13 unsigned webhook POST → 401 (signature verified before parsing; CRITICAL audit event)" $(ok "$(code "$R")" 401) "$(code "$R")"
R=$(req $API/admin/whatsapp/templates -H "$A"); check "14 four seeded templates" $(ge "$(body "$R" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)))')" 4) "$(body "$R" | head -c 120)"
R=$(req "$API/admin/whatsapp/messages?limit=5" -H "$A"); check "15 message log is paginated" $(ok "$(body "$R" | json limit)" 5) "$(body "$R" | head -c 150)"

# ── workflows: CRUD ──────────────────────────────────────────────────────────
R=$(req $API/admin/automation/workflows -H "$A")
check "16 four built-in workflows, all DRAFT" $(ok "$(body "$R" | python3 -c 'import sys,json;w=[x for x in json.load(sys.stdin) if x["isBuiltIn"]];print(len(w) if all(x["status"]=="DRAFT" for x in w) else -1)')" 4) "$(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/segments -H "$A" -H "$H" -d "{\"name\":\"T3C seg $N\",\"rules\":{\"operator\":\"AND\",\"conditions\":[{\"type\":\"marketing_consent\",\"value\":true}]}}"); SEG=$(body "$R" | json id)
STEPS="[{\"stepType\":\"CONDITION\",\"config\":{\"field\":\"customer.totalOrders\",\"operator\":\"gte\",\"value\":0,\"trueNextStepOrder\":1,\"falseNextStepOrder\":3}},{\"stepType\":\"SEND_WHATSAPP\",\"config\":{\"templateId\":\"order_confirmation\",\"params\":{\"1\":\"{{customer.firstName}}\",\"2\":\"{{order.number}}\",\"3\":\"{{order.total}}\"}}},{\"stepType\":\"ADD_TO_SEGMENT\",\"config\":{\"segmentId\":\"$SEG\"}},{\"stepType\":\"END\",\"config\":{}}]"
R=$(req -X POST $API/admin/automation/workflows -H "$A" -H "$H" -d "{\"name\":\"T3C flow $N\",\"triggerType\":\"MANUAL\",\"goalEventType\":\"PURCHASE\",\"steps\":$STEPS}"); WF=$(body "$R" | json id)
check "17 create workflow → 201, starts DRAFT with 4 steps" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | json status)" = DRAFT ] && [ "$(body "$R" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)["steps"]))')" = 4 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/automation/workflows -H "$A" -H "$H" -d "{\"name\":\"T3C bad $N\",\"triggerType\":\"MANUAL\",\"steps\":[{\"stepType\":\"WAIT\",\"config\":{\"amount\":0,\"unit\":\"hours\"}}]}"); check "18 invalid step config → 400" $(ok "$(code "$R")" 400) "$(code "$R") $(body "$R" | head -c 160)"
R=$(req -X POST $API/admin/automation/workflows -H "$A" -H "$H" -d "{\"name\":\"T3C bad2 $N\",\"triggerType\":\"MANUAL\",\"steps\":[{\"stepType\":\"SEND_WHATSAPP\",\"config\":{\"templateId\":\"no_such_template\"}}]}"); check "19 unknown template → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X PATCH $API/admin/automation/workflows/$WF/status -H "$A" -H "$H" -d '{"status":"active"}'); check "20 activate while WhatsApp unconfigured → 400 (never 500)" $(ok "$(code "$R")" 400) "$(code "$R") $(body "$R" | head -c 160)"
R=$(req -X PATCH $API/admin/automation/workflows/$WF -H "$A" -H "$H" -d '{"description":"edited"}'); check "21 PATCH without steps keeps the steps" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)["steps"]))')" = 4 ] && echo 0 || echo 1) "$(code "$R")"

# ── execution via queue: manual trigger on the DRAFT test workflow (customer has no WhatsApp... they DO have consent, but WhatsApp is unconfigured) ──
R=$(req -X POST $API/admin/automation/workflows/$WF/trigger -H "$A" -H "$H" -d "{\"customerIds\":[\"$CID\"]}"); check "22 manual trigger → enrolled 1" $(ok "$(body "$R" | json enrolled)" 1) "$(body "$R")"
for i in $(seq 1 20); do ST=$(q "select status from \"WorkflowEnrollment\" where \"workflowId\"='$WF' and \"customerId\"='$CID' order by \"startedAt\" desc limit 1"); [ "$ST" = COMPLETED ] && break; sleep 1; done
check "23 enrollment ran through the queue to COMPLETED" $(ok "$ST" COMPLETED) "status=$ST"
check "24 step logs: condition ok, send skipped (not configured), segment add ok, end ok" $(ok "$(q "select string_agg(\"stepType\"||':'||status, ',' order by \"executedAt\") from \"WorkflowStepLog\" where \"enrollmentId\" in (select id from \"WorkflowEnrollment\" where \"workflowId\"='$WF')")" "CONDITION:completed,SEND_WHATSAPP:skipped,ADD_TO_SEGMENT:completed,END:completed") "$(q "select \"stepType\",status from \"WorkflowStepLog\"")"
check "25 ADD_TO_SEGMENT created the membership" $(ok "$(q "select count(*) from \"CustomerSegmentMembership\" where \"customerId\"='$CID' and \"segmentId\"='$SEG' and \"isActive\"")" 1) "no membership"
check "26 no WhatsAppMessage when WhatsApp isn't configured" $(ok "$(q "select count(*) from \"WhatsAppMessage\" where \"customerId\"='$CID'")" 0) "message created"

# ── consent gate with (fake) credentials ─────────────────────────────────────
R=$(req -X PATCH $API/admin/settings -H "$A" -H "$H" -d '{"whatsapp.phone_number_id":"123456789012345","whatsapp.access_token":"FAKE_TOKEN_FOR_TESTS_0123456789","whatsapp.app_secret":"t3c-app-secret","whatsapp.webhook_verify_token":"t3c-verify-token"}'); check "27 WhatsApp credentials save via settings (secrets masked in response)" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json whatsapp.access_token)" != "FAKE_TOKEN_FOR_TESTS_0123456789" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req $API/admin/whatsapp/status -H "$A"); check "28 status now configured:true" $(ok "$(body "$R" | json configured)" True) "$(body "$R")"
R=$(req "$API/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=t3c-verify-token&hub.challenge=hello123"); check "29 webhook verify with right token echoes the challenge" $([ "$(code "$R")" = 200 ] && [ "$(body "$R")" = hello123 ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"
# a second customer WITHOUT any consent record, whose Customer.whatsappConsent flag is set (must not be enough)
R=$(req -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"No\",\"lastName\":\"Consent\",\"email\":\"t3c-b-$N@example.com\",\"phone\":\"8$(printf %09d $((N % 1000000000)))\",\"password\":\"Test@123456\",\"marketingConsent\":true,\"whatsappConsent\":true}"); NID=$(body "$R" | json user.id)
req -X POST $API/admin/automation/workflows/$WF/trigger -H "$A" -H "$H" -d "{\"customerIds\":[\"$NID\",\"$CID\"]}" >/dev/null
for i in $(seq 1 25); do DONE=$(q "select count(*) from \"WorkflowEnrollment\" where \"workflowId\"='$WF' and status='COMPLETED' and \"customerId\" in ('$NID','$CID')"); [ "$DONE" -ge 3 ] && break; sleep 1; done
check "30 customer without a ConsentRecord is never messaged (flag alone is not enough)" $(ok "$(q "select count(*) from \"WhatsAppMessage\" where \"customerId\"='$NID'")" 0) "message to non-consented customer"
check "31 …and their step log says no consent" $(ok "$(q "select result->>'reason' from \"WorkflowStepLog\" where \"stepType\"='SEND_WHATSAPP' and \"enrollmentId\" in (select id from \"WorkflowEnrollment\" where \"workflowId\"='$WF' and \"customerId\"='$NID')")" "No consent") "$(q "select result from \"WorkflowStepLog\" where \"stepType\"='SEND_WHATSAPP'")"
check "32 consented customer: a send was attempted and logged (FAILED/SENT — fake credentials)" $(ge "$(q "select count(*) from \"WhatsAppMessage\" where \"customerId\"='$CID' and status in ('FAILED','SENT') and \"workflowStepLogId\" is not null")" 1) "$(q "select status,\"errorMessage\" from \"WhatsAppMessage\" where \"customerId\"='$CID'")"
check "33 enrollments still COMPLETED after a failed send (failure doesn't crash the flow)" $(ok "$(q "select count(*) from \"WorkflowEnrollment\" where \"workflowId\"='$WF' and status='FAILED'")" 0) "failed enrollments"
# consent withdrawal by admin blocks the next send
R=$(req -X POST $API/admin/customers/$CID/consent -H "$A" -H "$H" -d '{"whatsappMarketing":false}'); check "34 admin removes WhatsApp consent" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json whatsappMarketing)" = False ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"
check "35 withdrawal is recorded as admin_removed" $(ok "$(q "select count(*) from \"ConsentRecord\" where \"customerId\"='$CID' and source='admin_removed' and not granted")" 1) "no admin_removed record"
BEFORE=$(q "select count(*) from \"WhatsAppMessage\" where \"customerId\"='$CID'")
req -X POST $API/admin/automation/workflows/$WF/trigger -H "$A" -H "$H" -d "{\"customerIds\":[\"$CID\"]}" >/dev/null
for i in $(seq 1 20); do DONE=$(q "select count(*) from \"WorkflowEnrollment\" where \"workflowId\"='$WF' and status='COMPLETED' and \"customerId\"='$CID'"); [ "$DONE" -ge 3 ] && break; sleep 1; done
check "36 after withdrawal no further message is created" $(ok "$(q "select count(*) from \"WhatsAppMessage\" where \"customerId\"='$CID'")" "$BEFORE") "message created after withdrawal"

# ── webhook signature + status updates ───────────────────────────────────────
MID=$(q "select id from \"WhatsAppMessage\" where \"customerId\"='$CID' limit 1"); TPL=$(q "select \"templateId\" from \"WhatsAppMessage\" where id='$MID'")
q "insert into \"WhatsAppMessage\"(id,\"customerId\",\"templateId\",phone,params,status,\"metaMessageId\",\"createdAt\") values ('t3c-m-$N','$CID','$TPL','+91$PH','[]','SENT','t3c-wamid-$N',now())" >/dev/null
PAY="{\"entry\":[{\"changes\":[{\"value\":{\"statuses\":[{\"id\":\"t3c-wamid-$N\",\"status\":\"delivered\"}]}}]}]}"
curl -s -o /dev/null -X POST $API/whatsapp/webhook -H "$H" -H "X-Hub-Signature-256: sha256=deadbeef" -d "$PAY"
check "37 webhook with a bad signature changes nothing" $(ok "$(q "select status from \"WhatsAppMessage\" where id='t3c-m-$N'")" SENT) "status changed"
SIG=$(printf '%s' "$PAY" | openssl dgst -sha256 -hmac t3c-app-secret | sed 's/.*= //')
curl -s -o /dev/null -X POST $API/whatsapp/webhook -H "$H" -H "X-Hub-Signature-256: sha256=$SIG" -d "$PAY"
check "38 correctly signed webhook marks the message DELIVERED" $(ok "$(q "select status from \"WhatsAppMessage\" where id='t3c-m-$N'")" DELIVERED) "$(q "select status from \"WhatsAppMessage\" where id='t3c-m-$N'")"

# ── activation, triggers, enrollments, stats ─────────────────────────────────
R=$(req -X POST $API/admin/automation/workflows -H "$A" -H "$H" -d "{\"name\":\"T3C welcome $N\",\"triggerType\":\"CUSTOMER_REGISTERED\",\"steps\":[{\"stepType\":\"SEND_WHATSAPP\",\"config\":{\"templateId\":\"order_confirmation\",\"params\":{\"1\":\"{{customer.firstName}}\"}}},{\"stepType\":\"END\",\"config\":{}}]}"); WR=$(body "$R" | json id)
R=$(req -X PATCH $API/admin/automation/workflows/$WR/status -H "$A" -H "$H" -d '{"status":"active"}'); check "39 activation succeeds once WhatsApp is configured" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json status)" = ACTIVE ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"New\",\"lastName\":\"Signup\",\"email\":\"t3c-c-$N@example.com\",\"phone\":\"7$(printf %09d $((N % 1000000000)))\",\"password\":\"Test@123456\"}"); SID=$(body "$R" | json user.id)
for i in $(seq 1 15); do E=$(q "select count(*) from \"WorkflowEnrollment\" where \"workflowId\"='$WR' and \"customerId\"='$SID'"); [ "$E" -ge 1 ] && break; sleep 1; done
check "40 registering a customer enrolls them in the CUSTOMER_REGISTERED workflow (via queue)" $(ge "$E" 1) "enrollments=$E"
R=$(req "$API/admin/automation/enrollments?workflowId=$WR" -H "$A"); check "41 enrollments endpoint filters by workflow" $(ge "$(body "$R" | json total)" 1) "$(body "$R" | head -c 200)"
R=$(req -X PATCH $API/admin/automation/workflows/$WR/status -H "$A" -H "$H" -d '{"status":"paused"}'); check "42 pause workflow" $(ok "$(body "$R" | json status)" PAUSED) "$(body "$R" | head -c 120)"
R=$(req -X POST $API/admin/automation/workflows -H "$A" -H "$H" -d "{\"name\":\"T3C cart $N\",\"triggerType\":\"CART_ABANDONED\",\"triggerConfig\":{\"delayMinutes\":60},\"steps\":[{\"stepType\":\"SEND_WHATSAPP\",\"config\":{\"templateId\":\"abandoned_cart_reminder\",\"params\":{\"1\":\"{{customer.firstName}}\"}}},{\"stepType\":\"END\",\"config\":{}}]}"); WC=$(body "$R" | json id)
req -X PATCH $API/admin/automation/workflows/$WC/status -H "$A" -H "$H" -d '{"status":"active"}' >/dev/null
VID=$(curl -s $API/products/nutropact-whey-protein-gold | json variants.0.id)
B4=$(redis-cli zcard bull:workflow-enrollment:delayed 2>/dev/null)
curl -s -o /dev/null -X POST $API/cart/items -H "$C" -H "$H" -d "{\"variantId\":\"$VID\",\"quantity\":1}"; sleep 1
AF=$(redis-cli zcard bull:workflow-enrollment:delayed 2>/dev/null)
check "43 adding to cart (logged in) schedules a delayed abandoned-cart check job" $([ -n "$AF" ] && [ "${AF:-0}" -gt "${B4:-0}" ] && echo 0 || echo 1) "delayed before=$B4 after=$AF"
R=$(req $API/admin/automation/stats -H "$A"); check "44 stats endpoint returns dashboard numbers" $([ -n "$(body "$R" | json activeWorkflows)" ] && [ -n "$(body "$R" | json avgConversionRate)" ] && echo 0 || echo 1) "$(body "$R")"
R=$(req $API/admin/automation/workflows/does-not-exist -H "$A"); check "45 unknown workflow → 404" $(ok "$(code "$R")" 404) "$(code "$R")"
R=$(req $API/admin/automation/workflows); check "46 automation endpoints require auth" $(ok "$(code "$R")" 401) "$(code "$R")"

cleanup
echo; echo "Passed: $PASS  Failed: $FAIL"; [ "$FAIL" = 0 ]
