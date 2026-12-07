#!/usr/bin/env bash
# Expanded Settings keys + signup form builder + email / phone verification. Requires the API on :3001 against a seeded DB.
# Verification tokens/OTPs are read from the API's dev log ($API_LOG, default $LOG_DIR/api.log) — only written outside production.
API=${API:-http://localhost:3001/api/v1}
API_LOG=${API_LOG:-${LOG_DIR:-/tmp}/api.log}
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
H='Content-Type: application/json'
TOKEN=$(curl -s -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}' | json accessToken)
A="Authorization: Bearer $TOKEN"
patch() { redis-cli --scan --pattern 'rl:SETTINGS_WRITE*' 2>/dev/null | xargs -r redis-cli del >/dev/null 2>&1; req -X PATCH $API/admin/settings -H "$A" -H "$H" -d "$1"; }
N=$(date +%s)$RANDOM

# ── settings keys, enums, limits ─────────────────────────────────────────────
R=$(patch '{"store.status":"OPEN","store.currency_position":"BEFORE","brand.primary_color":"#FF6600","brand.watermark_position":"CENTER","seo.twitter_card":"summary_large_image","tax.round_tax":"ROUND","email.smtp_secure":"STARTTLS","products.default_sort":"newest","shipping.cod_enabled":"true","shipping.dispatch_cutoff_time":"15:00","tax.category_slabs":"[{\"category\":\"Supplements\",\"hsn\":\"2106\",\"rate\":18}]"}')
check "S1 new keys accepted (incl. shipping.cod_enabled=true, which the old numeric rule would reject)" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(patch '{"store.status":"BROKEN"}'); check "S2 invalid enum -> 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(patch '{"store.status":"open"}'); check "S2b enums are case-sensitive -> 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(patch '{"brand.primary_color":"orange"}'); check "S3 invalid hex colour -> 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(patch '{"shipping.flat_rate":"abc"}'); check "S4 non-numeric shipping.flat_rate still rejected" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(patch '{"products.image_quality":"20"}'); check "S4b image quality below 50 -> 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(patch "{\"store.tagline\":\"$(python3 -c 'print("x"*501)')\"}"); check "S5 default 500-char limit" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(patch "{\"policies.privacy_policy\":\"$(python3 -c 'print("x"*40000)')\"}"); check "S6 policies.* accepts 40k chars" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R")"
R=$(patch "{\"policies.privacy_policy\":\"$(python3 -c 'print("x"*50001)')\"}"); check "S6b policies.* rejects >50k" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
patch '{"policies.privacy_policy":""}' >/dev/null
R=$(patch '{"tax.category_slabs":"not json"}'); check "S7 tax.category_slabs must be valid JSON" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(patch '{"email.smtp_host":"smtp.example.test","email.smtp_password":"S3cretPass!"}'); R=$(req $API/admin/settings -H "$A")
check "S8 email.smtp_password is masked on GET" $([ "$(body "$R" | json email.smtp_password)" != "S3cretPass!" ] && body "$R" | grep -q '••' && echo 0 || echo 1) "$(body "$R" | json email.smtp_password)"
R=$(req $API/public/settings)
check "S9 public settings: store info present, no email/payment/bank keys, no secrets" $([ "$(code "$R")" = 200 ] && body "$R" | grep -q '"store.name"' && ! body "$R" | grep -qE 'email\.|payment\.|S3cretPass|bank_' && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
patch '{"email.smtp_host":"","email.smtp_password":""}' >/dev/null

# ── signup form schema ───────────────────────────────────────────────────────
BAD='[{"id":"s1","title":"Goals","order":1,"fields":[{"id":"f1","label":"Goal","type":"select","required":true,"options":["Only one"],"order":1}]}]'
R=$(patch "$(python3 -c "import json,sys;print(json.dumps({'signup.form_schema':sys.argv[1]}))" "$BAD")"); check "F1 select with <2 options rejected" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
SCHEMA='[{"id":"sec_a","title":"Health Goals","order":1,"fields":[{"id":"goal","label":"Primary goal","type":"select","required":true,"placeholder":"","helpText":"","options":["Weight loss","Muscle gain"],"order":1},{"id":"notes","label":"Dietary restrictions","type":"textarea","required":false,"placeholder":"","helpText":"","options":[],"order":2},{"id":"age","label":"Age","type":"number","required":false,"placeholder":"","helpText":"","options":[],"order":3}]}]'
R=$(patch "$(python3 -c "import json,sys;print(json.dumps({'signup.form_schema':sys.argv[1]}))" "$SCHEMA")"); check "F2 valid schema saved" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req $API/public/settings/signup); check "F3 public signup config returns the schema" $([ "$(body "$R" | json schema.0.title)" = "Health Goals" ] && [ "$(body "$R" | json emailVerifyRequired)" = False ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"

# ── registration with custom fields ──────────────────────────────────────────
PH() { printf '9%09d' $(( ($1 + RANDOM) % 1000000000 )); }
reg() { # email phone customFieldsJson
  req -X POST $API/auth/register -H "$H" -d "{\"name\":\"Sig Test\",\"email\":\"$1\",\"phone\":\"$2\",\"password\":\"Test@123456\",\"customFields\":$3}"; }
E1="sig-a-$N@example.com"
R=$(reg "$E1" "$(PH 11)" '{"notes":"vegan"}'); check "F4 missing required custom field -> 400" $([ "$(code "$R")" = 400 ] && body "$R" | grep -qi "primary goal" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(reg "$E1" "$(PH 12)" '{"goal":"Nonsense"}'); check "F5 option outside the list -> 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
E2="sig-b-$N@example.com"
R=$(reg "$E2" "$(PH 13)" '{"goal":"Muscle gain","age":"31","bogus":"drop-me"}'); check "F6 valid registration returns tokens" $([ "$(code "$R")" = 201 ] && [ -n "$(body "$R" | json accessToken)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
if [ -n "$DATABASE_URL" ]; then
  M=$(psql "$DATABASE_URL" -tAc "select metadata::text from \"Customer\" where email='$E2'")
  check "F7 answers saved under metadata.customFields; unknown ids dropped; no pendingVerification" $(python3 -c "
import json,sys;m=json.loads(sys.argv[1]);c=m['customFields'];assert c=={'goal':'Muscle gain','age':31},c;assert 'pendingVerification' not in m" "$M" 2>/dev/null && echo 0 || echo 1) "$M"
fi

# ── email verification ───────────────────────────────────────────────────────
patch '{"signup.email_verify_required":"true"}' >/dev/null
E3="sig-c-$N@example.com"; P3=$(PH 21)
R=$(reg "$E3" "$P3" '{"goal":"Weight loss"}')
check "V1 register with email verification on -> PENDING_EMAIL_VERIFICATION and no tokens" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | json status)" = PENDING_EMAIL_VERIFICATION ] && [ -z "$(body "$R" | json accessToken)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req -X POST $API/auth/login -H "$H" -d "{\"email\":\"$E3\",\"password\":\"Test@123456\"}")
check "V2 login blocked until verified (403 EMAIL_NOT_VERIFIED)" $([ "$(code "$R")" = 403 ] && body "$R" | grep -q EMAIL_NOT_VERIFIED && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
sleep 1
LINK_TOKEN=$(grep -a "Email verification link for $E3" "$API_LOG" 2>/dev/null | tail -1 | sed -E 's/\x1b\[[0-9;]*m//g' | tr -d '\r' | sed -E 's/.*token=([A-Za-z0-9_-]+).*/\1/')
if [ -n "$LINK_TOKEN" ]; then
  R=$(req -X POST $API/auth/verify-email -H "$H" -d '{"token":"not-a-real-token"}'); check "V3 bad token -> 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
  R=$(req -X POST $API/auth/verify-email -H "$H" -d "{\"token\":\"$LINK_TOKEN\"}"); check "V4 valid token verifies the email" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json status)" = VERIFIED ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
  R=$(req -X POST $API/auth/verify-email -H "$H" -d "{\"token\":\"$LINK_TOKEN\"}"); check "V5 token is single-use" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
  R=$(req -X POST $API/auth/login -H "$H" -d "{\"email\":\"$E3\",\"password\":\"Test@123456\"}"); check "V6 login works after verification" $([ "$(code "$R")" = 200 ] && [ -n "$(body "$R" | json accessToken)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
else
  check "V3-V6 could not read the verification link from $API_LOG" 1 "dev link not logged (production mode, or API_LOG wrong)"
fi
R=$(req -X POST $API/auth/resend-verification -H "$H" -d "{\"email\":\"nobody-$N@example.com\",\"channel\":\"email\"}"); check "V7 resend answers generically for unknown accounts" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R")"
patch '{"signup.email_verify_required":"false"}' >/dev/null

# ── phone OTP verification ───────────────────────────────────────────────────
patch '{"signup.phone_otp_required":"true"}' >/dev/null
E4="sig-d-$N@example.com"; P4=$(PH 31)
R=$(reg "$E4" "$P4" '{"goal":"Weight loss"}')
check "O1 register with phone OTP on -> PENDING_PHONE_VERIFICATION, phone masked, no tokens" $([ "$(body "$R" | json status)" = PENDING_PHONE_VERIFICATION ] && [ -z "$(body "$R" | json accessToken)" ] && ! body "$R" | grep -q "$P4" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req -X POST $API/auth/login -H "$H" -d "{\"email\":\"$E4\",\"password\":\"Test@123456\"}"); check "O2 login blocked (PHONE_NOT_VERIFIED)" $([ "$(code "$R")" = 403 ] && body "$R" | grep -q PHONE_NOT_VERIFIED && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
sleep 1
OTP=$(grep -a "Phone OTP for .*$P4" "$API_LOG" 2>/dev/null | tail -1 | sed -E 's/\x1b\[[0-9;]*m//g' | tr -d '\r' | sed -E 's/.*: ([0-9]{6})\s*$/\1/')
if [ -n "$OTP" ]; then
  WRONG=$([ "$OTP" = 000000 ] && echo 111111 || echo 000000)
  R=$(req -X POST $API/auth/verify-phone -H "$H" -d "{\"email\":\"$E4\",\"code\":\"$WRONG\"}"); check "O3 wrong code -> 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
  R=$(req -X POST $API/auth/verify-phone -H "$H" -d "{\"email\":\"$E4\",\"code\":\"$OTP\"}"); check "O4 correct code verifies" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json status)" = VERIFIED ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
  R=$(req -X POST $API/auth/login -H "$H" -d "{\"email\":\"$E4\",\"password\":\"Test@123456\"}"); check "O5 login works after OTP" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R")"
else
  check "O3-O5 could not read the OTP from $API_LOG" 1 "dev OTP not logged"
fi
patch '{"signup.phone_otp_required":"false"}' >/dev/null

# ── brute force: 5 wrong codes invalidate the OTP ────────────────────────────
patch '{"signup.phone_otp_required":"true"}' >/dev/null
E5="sig-e-$N@example.com"; P5=$(PH 41); reg "$E5" "$P5" '{"goal":"Weight loss"}' >/dev/null; sleep 1
OTP5=$(grep -a "Phone OTP for .*$P5" "$API_LOG" 2>/dev/null | tail -1 | sed -E 's/\x1b\[[0-9;]*m//g' | tr -d '\r' | sed -E 's/.*: ([0-9]{6})\s*$/\1/')
if [ -n "$OTP5" ]; then
  W=$([ "$OTP5" = 000000 ] && echo 111111 || echo 000000)
  for i in 1 2 3 4 5; do req -X POST $API/auth/verify-phone -H "$H" -d "{\"email\":\"$E5\",\"code\":\"$W\"}" >/dev/null; done
  R=$(req -X POST $API/auth/verify-phone -H "$H" -d "{\"email\":\"$E5\",\"code\":\"$OTP5\"}"); check "O6 after 5 wrong attempts even the right code is rejected" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
fi
patch '{"signup.phone_otp_required":"false","signup.form_schema":""}' >/dev/null
R=$(req $API/public/settings/signup); check "C1 cleanup: schema cleared, verification off" $([ "$(body "$R" | json emailVerifyRequired)" = False ] && [ "$(body "$R" | json phoneOtpRequired)" = False ] && [ "$(body "$R" | json schema)" = "[]" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"

echo "---- Passed: $PASS  Failed: $FAIL"; exit $FAIL
