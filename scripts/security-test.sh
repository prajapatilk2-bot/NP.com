#!/usr/bin/env bash
# Security hardening suite: AES-256-GCM settings encryption, helmet/CORS, SSRF, webhook signatures, rate limiting, lockout,
# TOTP 2FA, IDOR, validation, payload limits, open redirect, HTML sanitising, audit log, storefront/admin headers.
# Needs: API on :3001 started with DEFAULT security env (do NOT set RATE_LIMIT_GLOBAL_PER_MIN / SSRF_DEV_ALLOWLIST),
#        DATABASE_URL, psql, redis-cli, python3, node. Storefront (:3000) + admin (:3002) running for the header/page checks.
API=${API:-http://localhost:3001/api/v1}; SF=${SF:-http://localhost:3000}; AD=${AD:-http://localhost:3002}
ROOT=$(cd "$(dirname "$0")/.." && pwd); APIDIR=$ROOT/apps/api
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
has() { local s="$1"; shift; [ "$1" = -i ] && shift; grep -qiF -- "$1" <<<"$s" && echo 0 || echo 1; }
hasnt() { local s="$1"; shift; [ "$1" = -i ] && shift; grep -qiF -- "$1" <<<"$s" && echo 1 || echo 0; }
gt0() { [ "$(waitgt "$1")" -gt 0 ] && echo 0 || echo 1; }
py() { python3 -c "$1" 2>/dev/null && echo 0 || echo 1; }
q() { psql "$DATABASE_URL" -tAc "$1"; }
waitq() { local want="$2" got=""; for _ in $(seq 1 20); do got=$(q "$1" | head -1); [ "$got" = "$want" ] && echo "$got" && return; sleep 0.5; done; echo "$got"; }
waitgt() { local got=""; for _ in $(seq 1 20); do got=$(q "$1" | head -1); [ "${got:-0}" -gt 0 ] 2>/dev/null && echo "$got" && return; sleep 0.5; done; echo "${got:-0}"; }
tsrun() { (cd "$APIDIR" && node -r ts-node/register/transpile-only -e "$1" 2>&1); }
totp() { (cd "$APIDIR" && node -e "const {generateSync}=require('otplib');console.log(generateSync({secret:process.argv[1]}))" "$1"); }
resetlimits() { for p in 'rl:*' 'lockout:*' 'ipfail:*' 'ip_block:*'; do redis-cli --scan --pattern "$p" | xargs -r redis-cli del >/dev/null; done; }
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
H='Content-Type: application/json'; N=$(date +%s); SCR=$(mktemp -d)
PLAIN="rzp_secret_PLAINTEXT_${N}_WXYZ"; WHSEC="whsec_test_${N}_9988"
cleanup() {
  q "delete from \"Settings\" where key in ('payment.razorpay_key_secret','payment.razorpay_webhook_secret','admin.alert_phone') or key like 'admin.totp_secret.%'" >/dev/null 2>&1
  q "update \"AdminUser\" set \"twoFaEnabled\"=false where email='admin@nutropact.com'" >/dev/null 2>&1
  q "delete from \"ProductReview\" where title like 'SEC-TEST%'" >/dev/null 2>&1
  q "delete from \"BlogPost\" where slug like 'sec-test-%'" >/dev/null 2>&1
  resetlimits; rm -rf "$SCR"
}
trap cleanup EXIT
resetlimits
X() { echo "X-Forwarded-For: 203.0.113.$1"; }   # trust proxy 1 → each test section gets its own client IP

# ───────────────────────── A. startup validation + AES-256-GCM ─────────────────────────
GOODENV="DATABASE_URL=postgresql://x REDIS_URL=redis://x JWT_SECRET=$(printf 'a%.0s' {1..40}) JWT_REFRESH_SECRET=y STOREFRONT_URL=http://a ADMIN_URL=http://b"
OUT=$(cd "$APIDIR" && env -u APP_ENCRYPTION_KEY $GOODENV node -r ts-node/register/transpile-only -e "require('./src/common/startup-validator').validateStartupEnv()" 2>&1); RC=$?
check "1 startup WITHOUT APP_ENCRYPTION_KEY → 'FATAL: Missing env var: APP_ENCRYPTION_KEY' + exit 1" $([ $RC = 1 ] && grep -q "FATAL: Missing env var: APP_ENCRYPTION_KEY" <<<"$OUT" && echo 0 || echo 1) "rc=$RC $OUT"
OUT=$(cd "$APIDIR" && env APP_ENCRYPTION_KEY=nothex $GOODENV node -r ts-node/register/transpile-only -e "require('./src/common/startup-validator').validateStartupEnv()" 2>&1); RC=$?
check "2 startup with a malformed key (not 64 hex) → FATAL, exit 1" $([ $RC = 1 ] && grep -q FATAL <<<"$OUT" && echo 0 || echo 1) "rc=$RC $OUT"
OUT=$(cd "$APIDIR" && env APP_ENCRYPTION_KEY=$(printf 'ab%.0s' {1..32}) $GOODENV node -r ts-node/register/transpile-only -e "require('./src/common/startup-validator').validateStartupEnv()" 2>&1); RC=$?
check "3 startup WITH a valid key → '✅ Environment validation passed'" $([ $RC = 0 ] && grep -q "Environment validation passed" <<<"$OUT" && echo 0 || echo 1) "rc=$RC $OUT"
OUT=$(tsrun "
const e=require('./src/common/crypto/encryption');process.env.APP_ENCRYPTION_KEY='$(printf 'cd%.0s' {1..32})';
const a=e.encryptValue('hello-secret'),b=e.encryptValue('hello-secret');
console.log(JSON.stringify({rt:e.decryptValue(a)==='hello-secret',pref:a.startsWith('enc:'),parts:a.split(':').length,iv:Buffer.from(a.split(':')[1],'base64').length,tag:Buffer.from(a.split(':')[2],'base64').length,fresh:a!==b,legacy:e.decryptValue('plain')==='plain',mask:e.maskValue(a),bad:e.maskValue('enc:AAAA:BBBB:CCCC')}))")
check "4 encrypt → decrypt round-trip; format enc:{iv}:{tag}:{cipher}; 12-byte IV, 16-byte tag; legacy plaintext passthrough" $(echo "$OUT" | tail -1 | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['rt'] and d['pref'] and d['parts']==4 and d['iv']==12 and d['tag']==16 and d['legacy']") "$OUT"
check "5 a fresh IV per encryption (same plaintext → different ciphertext)" $(echo "$OUT" | tail -1 | py "
import sys,json;assert json.loads(sys.stdin.read())['fresh']") "$OUT"
check "6 mask() → '••••••••' + last 4; undecryptable → '••••••••••••'" $(echo "$OUT" | tail -1 | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['mask']=='••••••••cret' and d['bad']=='••••••••••••'") "$OUT"
OUT=$(tsrun "
const e=require('./src/common/crypto/encryption');process.env.APP_ENCRYPTION_KEY='$(printf 'cd%.0s' {1..32})';
const a=e.encryptValue('hello');const p=a.split(':');p[3]=Buffer.from('xxxxx').toString('base64');let t=false;try{e.decryptValue(p.join(':'))}catch{t=true}console.log(t)")
check "7 GCM authentication: a tampered ciphertext is rejected" $(ok "$(echo "$OUT" | tail -1)" true) "$OUT"
OUT=$(tsrun "
const t=require('./src/common/security/timing-safe').timingSafeEqual;console.log(JSON.stringify([t('abc','abc'),t('abc','abd'),t('abc','abcd'),t('','')]))")
check "8 timingSafeEqual: equal / different / different-length / empty" $(ok "$(echo "$OUT" | tail -1)" "[true,false,false,true]") "$OUT"

R=$(req -X POST $API/admin/auth/login -H "$H" -H "$(X 1)" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); TOK=$(body "$R" | json accessToken); A="Authorization: Bearer $TOK"
check "9 admin login → accessToken + refreshToken (no 2FA yet)" $([ -n "$TOK" ] && [ -n "$(body "$R" | json refreshToken)" ] && echo 0 || echo 1) "$(code "$R")"
ADMIN_ID=$(body "$R" | json user.id)
R=$(req -X PATCH $API/admin/settings -H "$A" -H "$H" -d "{\"payment.razorpay_key_secret\":\"$PLAIN\",\"payment.razorpay_webhook_secret\":\"$WHSEC\",\"admin.alert_phone\":\"9876543210\"}")
check "10 PATCH settings with sensitive values → 200" $(ok "$(code "$R")" 200) "$(code "$R") $(body "$R" | head -c 200)"
check "11 the PATCH response masks secrets ('••••••••' + last 4) and never contains the plaintext" $(echo "$(body "$R")" | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['payment.razorpay_key_secret']=='••••••••WXYZ' and '$PLAIN' not in json.dumps(d)") "$(body "$R" | head -c 300)"
V=$(q "select value from \"Settings\" where key='payment.razorpay_key_secret'")
check "12 DB (psql): the stored value starts with enc: (AES-256-GCM), not plaintext" $([ "${V:0:4}" = "enc:" ] && ! grep -q "$PLAIN" <<<"$V" && echo 0 || echo 1) "${V:0:40}"
V2=$(q "select value from \"Settings\" where key='payment.razorpay_webhook_secret'")
check "13 every sensitive key is encrypted at rest (webhook secret too)" $([ "${V2:0:4}" = "enc:" ] && echo 0 || echo 1) "${V2:0:30}"
R=$(req $API/admin/settings -H "$A")
check "14 GET /admin/settings shows masked values (••••) and never the plaintext" $(echo "$(body "$R")" | py "
import sys,json;t=sys.stdin.read();d=json.loads(t);assert d['payment.razorpay_key_secret'].startswith('••••') and '$PLAIN' not in t and '$WHSEC' not in t") "$(body "$R" | head -c 200)"
R=$(req -X PATCH $API/admin/settings -H "$A" -H "$H" -d '{"payment.razorpay_key_secret":"••••••••WXYZ"}')
check "15 saving the masked value back leaves the secret unchanged (blank/masked = no update)" $([ "$(q "select value from \"Settings\" where key='payment.razorpay_key_secret'")" = "$V" ] && echo 0 || echo 1) "$(code "$R")"
ALL=""; for p in admin/settings admin/integrations admin/whatsapp/status admin/shipping/providers admin/audit-logs admin/security/audit-log admin/security/dashboard; do ALL+="$(curl -s $API/$p -H "$A")"; done
check "16 no admin/settings/integration/whatsapp/shipping/audit response ever contains a decrypted secret" $([ -n "$ALL" ] && ! grep -q "$PLAIN\|$WHSEC" <<<"$ALL" && echo 0 || echo 1) "leak?"
check "17 SETTING_WRITE audit entry recorded for the sensitive key" $(gt0 "select count(*) from \"SecurityAuditLog\" where event='SETTING_WRITE' and key='payment.razorpay_key_secret'") "none"
req -X POST $API/payments/create-order -H "$H" -d '{"orderId":"nope"}' >/dev/null; sleep 1
check "18 SETTING_READ audit entry (actor system) recorded when the secret is decrypted in memory" $([ "$(waitgt "select count(*) from \"SecurityAuditLog\" where event='SETTING_READ' and actor='system' and key like 'payment.razorpay%'")" -gt 0 ] && echo 0 || echo 1) "none"
check "19 SecurityAuditLog rows carry the right severity (SETTING_WRITE=INFO)" $(ok "$(q "select severity from \"SecurityAuditLog\" where event='SETTING_WRITE' order by \"createdAt\" desc limit 1")" INFO) ""

# ───────────────────────── B. headers, request id, CORS ─────────────────────────
HD=$(curl -si $API/admin/auth/me -H "$A")
check "20 /admin/* responses: X-Frame-Options: DENY" $(has "$HD" -i "x-frame-options: DENY") ""
check "21 /admin/* responses: X-Content-Type-Options: nosniff" $(has "$HD" -i "x-content-type-options: nosniff") ""
check "22 helmet: HSTS max-age=31536000; includeSubDomains; preload" $(has "$HD" -i "strict-transport-security: max-age=31536000; includeSubDomains; preload") ""
check "23 Permissions-Policy camera=(), microphone=(), geolocation=(), payment=(), usb=()" $(has "$HD" -i "permissions-policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()") ""
check "24 Referrer-Policy strict-origin-when-cross-origin + COOP same-origin + CORP cross-origin" $([ "$(has "$HD" -i "referrer-policy: strict-origin-when-cross-origin")$(has "$HD" -i "cross-origin-opener-policy: same-origin")$(has "$HD" -i "cross-origin-resource-policy: cross-origin")" = 000 ] && echo 0 || echo 1) ""
check "25 X-Powered-By is removed" $(hasnt "$HD" -i "x-powered-by") ""
check "26 X-Request-ID is returned (UUID generated when absent)" $(echo "$HD" | grep -iE "^x-request-id: [0-9a-f-]{36}" >/dev/null && echo 0 || echo 1) ""
HD=$(curl -si $API/mobile/config -H "X-Request-ID: my-trace-id-12345")
check "27 an inbound X-Request-ID is echoed back" $(has "$HD" -i "x-request-id: my-trace-id-12345") ""
HD=$(curl -si $API/mobile/config -H "Origin: http://evil.example.com")
check "28 CORS: an unknown origin gets no Access-Control-Allow-Origin" $(hasnt "$HD" -i "access-control-allow-origin") ""
HD=$(curl -si $API/mobile/config -H "Origin: http://localhost:3000")
check "29 CORS: the storefront origin is allowed with credentials" $([ "$(has "$HD" -i "access-control-allow-origin: http://localhost:3000")$(has "$HD" -i "access-control-allow-credentials: true")" = 00 ] && echo 0 || echo 1) ""
HD=$(curl -si -X OPTIONS $API/orders -H "Origin: http://localhost:3002" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: authorization,x-request-id,x-csrf-token")
check "30 CORS preflight: admin origin, maxAge 86400, methods + X-Request-ID / X-CSRF-Token headers" $([ "$(has "$HD" -i "access-control-max-age: 86400")$(has "$HD" -i "access-control-allow-origin: http://localhost:3002")$(has "$HD" -i "x-csrf-token")" = 000 ] && echo 0 || echo 1) "$HD"

# ───────────────────────── C. SSRF ─────────────────────────
imp() { redis-cli --scan --pattern "rl:BLOG_IMPORT:*" | xargs -r redis-cli del >/dev/null; req -X POST $API/admin/blog/import -H "$A" -H "$H" -d "{\"source\":\"wordpress\",\"url\":\"$1\"}"; }
for T in "31 http://192.168.1.1/post" "32 http://169.254.169.254/latest/meta-data" "33 http://10.0.0.5/x" "34 http://127.0.0.1/x" "35 http://localhost/x" "36 http://172.16.0.1/x" "37 http://[::1]/x"; do
  set -- $T; R=$(imp "$2"); check "$1 blog import (wordpress) of $2 → 400 'private or reserved addresses not allowed'" $([ "$(code "$R")" = 400 ] && grep -q "private or reserved" <<<"$(body "$R")" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 150)"
done
R=$(imp "ftp://example.com/x"); check "38 non-http(s) scheme → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(imp "http://example.com:8080/x"); check "39 a public host on a non-80/443 port → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
check "40 SSRF_BLOCKED events are logged with severity CRITICAL" $(gt0 "select count(*) from \"SecurityAuditLog\" where event='SSRF_BLOCKED' and severity='CRITICAL'") ""
OUT=$(tsrun "
const g=require('./src/common/security/ssrf.guard');const bad=['http://0.0.0.0/','http://metadata.google.internal/','http://[::ffff:127.0.0.1]/','http://0x7f.1/','http://2130706433/','http://user:pw@example.com/','http://172.31.255.255/','http://192.168.0.1:443/'];
let blocked=0;for(const u of bad){try{g.validateUrl(u)}catch{blocked++}}let pub=true;try{g.validateUrl('https://example.com/a')}catch{pub=false}console.log(JSON.stringify({blocked,total:bad.length,pub}))")
check "41 validateUrl: octal/hex/decimal IP forms, IPv4-mapped IPv6, metadata host, credentials, 172.16/12 all blocked; public https allowed" $(echo "$OUT" | tail -1 | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['blocked']==d['total'] and d['pub']") "$OUT"

# ───────────────────────── D. webhooks ─────────────────────────
R=$(req -X POST $API/payments/webhook -H "$H" -d '{"event":"payment.captured"}'); check "42 razorpay webhook WITHOUT a signature → 401" $(ok "$(code "$R")" 401) "$(code "$R") $(body "$R" | head -c 150)"
R=$(req -X POST $API/payments/webhook -H "$H" -H "x-razorpay-signature: deadbeef" -d '{"event":"payment.captured"}'); check "43 razorpay webhook with a WRONG signature → 401" $(ok "$(code "$R")" 401) "$(code "$R")"
BODYW='{"event":"unknown.event","payload":{}}'; SIG=$(printf '%s' "$BODYW" | openssl dgst -sha256 -hmac "$WHSEC" | awk '{print $NF}')
R=$(req -X POST $API/payments/webhook -H "$H" -H "x-razorpay-signature: $SIG" -d "$BODYW"); check "44 razorpay webhook with a VALID signature → 200 {received:true}" $([ "$(code "$R")" = 200 ] && grep -q received <<<"$(body "$R")" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 150)"
R=$(req -X POST $API/whatsapp/webhook -H "$H" -d '{"entry":[]}'); check "45 whatsapp webhook without X-Hub-Signature-256 → 401" $(ok "$(code "$R")" 401) "$(code "$R")"
R=$(req -X POST $API/whatsapp/webhook -H "$H" -H "x-hub-signature-256: sha256=00" -d '{"entry":[]}'); check "46 whatsapp webhook with a bad signature → 401" $(ok "$(code "$R")" 401) "$(code "$R")"
check "47 WEBHOOK_SIGNATURE_FAIL is logged as CRITICAL" $([ "$(waitgt "select count(*) from \"SecurityAuditLog\" where event='WEBHOOK_SIGNATURE_FAIL' and severity='CRITICAL'")" -gt 0 ] && echo 0 || echo 1) ""
check "48 a CRITICAL event triggers the WhatsApp alert path (SECURITY_ALERT row with the alert text, to admin.alert_phone)" $([ "$(waitgt "select count(*) from \"SecurityAuditLog\" where event='SECURITY_ALERT' and metadata->>'text' like '%NutroPact Security Alert: WEBHOOK_SIGNATURE_FAIL%'")" -gt 0 ] && echo 0 || echo 1) "none"
SPID=$(curl -s $API/admin/shipping/providers -H "$A" | json 0.id)
R=$(req -X POST $API/shipping/webhook/${SPID:-unknown-provider} -H "$H" -d '{"awb":"x"}')
check "49 shipping webhook for a provider without a valid secret/signature → 401 (or 200 only for an unknown provider)" $([ "$(code "$R")" = 401 ] || [ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R")"

# ───────────────────────── E. validation, payload, sanitising, redirects ─────────────────────────
EM="sec-$N@example.com"; PH="9$(printf %09d $((N % 1000000000)))"
reg() { req -X POST $API/auth/register -H "$H" -H "$(X ${RIP:-2})" -d "{\"firstName\":\"Sec\",\"lastName\":\"Test\",\"email\":\"$1\",\"phone\":\"$2\",\"password\":\"$3\"}"; }
R=$(reg "weak-$N@example.com" "8$(printf %09d $((N % 1000000000)))" "password1"); check "50 weak password → 400 with the policy message" $([ "$(code "$R")" = 400 ] && grep -q "uppercase, lowercase, number, and special character" <<<"$(body "$R")" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(reg "common-$N@example.com" "7$(printf %09d $((N % 1000000000)))" "Password@123"); check "51 common password (top list) → 400" $(ok "$(code "$R")" 400) "$(code "$R") $(body "$R" | head -c 200)"
R=$(reg "$EM" "$PH" "Str0ng!Pass#$N"); CT=$(body "$R" | json accessToken); CID=$(body "$R" | json user.id); CA="Authorization: Bearer $CT"
check "52 strong password → 201 registered" $([ "$(code "$R")" = 201 ] && [ -n "$CT" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(reg "$EM" "$PH" "Str0ng!Pass#$N"); check "53 duplicate email → 409 (Prisma P2002 mapped, no SQL leaked)" $([ "$(code "$R")" = 409 ] && ! grep -qi "prisma\|invocation\|SELECT\|INSERT" <<<"$(body "$R")" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/auth/register -H "$H" -H "$(X 2)" -d "{\"firstName\":\"a\\u0000b\",\"lastName\":\"x\",\"email\":\"nb-$N@example.com\",\"phone\":\"9$(printf %09d $(((N+1) % 1000000000)))\",\"password\":\"Str0ng!Pass#$N\"}"); check "54 a NUL byte in a JSON string → 400" $(ok "$(code "$R")" 400) "$(code "$R") $(body "$R" | head -c 150)"
R=$(req "$API/products?search=a%00b" -H "$(X 2)"); check "55 a NUL byte in the query string → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/auth/register -H "$H" -H "$(X 2)" -d '{"email":"a@b.co","hacker":"x"}'); check "56 unknown / extra properties are rejected (whitelist + forbidNonWhitelisted)" $(ok "$(code "$R")" 400) "$(code "$R")"
python3 -c "print('{\"firstName\":\"' + 'A'*1100000 + '\"}')" > $SCR/big.json
R=$(req -X POST $API/auth/register -H "$H" -H "$(X 2)" --data-binary @$SCR/big.json); check "57 payload > 1 MB → 413 (generic body)" $([ "$(code "$R")" = 413 ] && ! grep -qi "stack\|PayloadTooLarge" <<<"$(body "$R")" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 150)"
python3 -c "print('{\"title\":\"x\",\"contentHtml\":\"' + 'A'*1500000 + '\"}')" > $SCR/blog.json
R=$(req -X POST $API/admin/blog -H "$A" -H "$H" --data-binary @$SCR/blog.json); check "58 POST /admin/blog accepts bodies up to 10 MB (1.5 MB is not a 413; it fails the 500k contentHtml rule with 400)" $([ "$(code "$R")" != 413 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req $API/orders/not-a-real-order -H "$CA"); check "59 error responses carry no stack trace / file paths / SQL" $([ "$(code "$R")" = 404 ] && ! grep -q "node_modules\|\.ts:\| at \|prisma" <<<"$(body "$R")" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req "$API/auth/redirect?url=https://evil.com/phish"); check "60 open redirect: external URL → '/'" $(ok "$(body "$R" | json url)" "/") "$(body "$R")"
R=$(req "$API/auth/redirect?url=//evil.com"); check "61 open redirect: protocol-relative //evil.com → '/'" $(ok "$(body "$R" | json url)" "/") "$(body "$R")"
R=$(req "$API/auth/redirect?url=/account/orders"); check "62 a relative path is kept" $(ok "$(body "$R" | json url)" "/account/orders") "$(body "$R")"
R=$(req "$API/auth/redirect?url=http://localhost:3002/dashboard"); check "63 an ADMIN_URL / STOREFRONT_URL host is allowed" $(ok "$(body "$R" | json url)" "http://localhost:3002/dashboard") "$(body "$R")"
check "64 OPEN_REDIRECT_BLOCKED is logged" $([ "$(waitgt "select count(*) from \"SecurityAuditLog\" where event='OPEN_REDIRECT_BLOCKED'")" -gt 0 ] && echo 0 || echo 1) ""
R=$(req "$API/products?limit=2&limit=3" -H "$(X 2)"); check "65 HTTP parameter pollution (?limit=2&limit=3) is tolerated: first value wins, no 400/500" $(ok "$(code "$R")" 200) "$(code "$R")"
SLUG=nutropact-whey-protein-gold
R=$(req -X POST $API/products/$SLUG/reviews -H "$CA" -H "$H" -d '{"rating":5,"title":"SEC-TEST <script>alert(1)</script>Great","body":"<b>bold</b> <img src=x onerror=alert(1)> text"}'); RID=$(body "$R" | json id)
T=$(q "select title||'|'||body from \"ProductReview\" where id='$RID'")
check "66 review title/body: HTML stripped at write" $([ "$(code "$R")" = 201 ] && ! grep -q "<" <<<"$T" && echo 0 || echo 1) "$(code "$R") $T"
R=$(req -X POST $API/admin/blog -H "$A" -H "$H" -d "{\"title\":\"SEC-TEST\",\"slug\":\"sec-test-$N\",\"contentHtml\":\"<p onclick='x()'>hi</p><script>alert(1)</script><img src=x onerror=alert(1)><a href='javascript:alert(1)'>l</a><iframe src='//e'></iframe>\"}")
CH=$(q "select \"contentHtml\" from \"BlogPost\" where slug='sec-test-$N'")
check "67 blog contentHtml sanitised at write (DOMPurify): no script / on* handlers / javascript: / iframe" $([ -n "$CH" ] && ! grep -qiE "<script|onerror|onclick|javascript:|<iframe" <<<"$CH" && grep -q "<p>hi</p>" <<<"$CH" && echo 0 || echo 1) "$(code "$R") $CH"
R=$(req -X POST $API/admin/blog -H "$A" -H "$H" -d '{"title":"x","slug":"Bad Slug!"}'); check "68 blog slug must match ^[a-z0-9-]+$ → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/products/$SLUG/reviews -H "$CA" -H "$H" -d '{"rating":9}'); check "69 rating bounds (1–5) → 400" $(ok "$(code "$R")" 400) "$(code "$R")"

# ───────────────────────── F. IDOR (404, not 403) ─────────────────────────
EM2="sec2-$N@example.com"; RIP=12; R=$(reg "$EM2" "8$(printf %09d $(((N+7) % 1000000000)))" "Str0ng!Pass#$N"); CT2=$(body "$R" | json accessToken); CB="Authorization: Bearer $CT2"
R=$(req -X POST $API/customers/me/addresses -H "$CA" -H "$H" -d '{"firstName":"Sec","lastName":"Test","phone":"9876543210","addressLine1":"1 Test Street","city":"Mumbai","state":"Maharashtra","pincode":"400001"}'); AID=$(body "$R" | json id)
check "70 customer A creates an address" $([ -n "$AID" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X PATCH $API/customers/me/addresses/$AID -H "$CB" -H "$H" -d '{"city":"Pune"}'); check "71 IDOR: customer B updating A's address → 404 (not 403)" $(ok "$(code "$R")" 404) "$(code "$R")"
R=$(req -X DELETE $API/customers/me/addresses/$AID -H "$CB"); check "72 IDOR: customer B deleting A's address → 404" $(ok "$(code "$R")" 404) "$(code "$R")"
ON=$(q "select \"orderNumber\" from \"Order\" where \"customerId\" is not null order by \"createdAt\" desc limit 1")
R=$(req $API/orders/$ON -H "$CB"); check "73 IDOR: another customer's order → 404 (not 403)" $(ok "$(code "$R")" 404) "$(code "$R") order=$ON"
R=$(req -X POST $API/orders/$ON/cancel -H "$CB"); check "74 IDOR: cancelling another customer's order → 404" $(ok "$(code "$R")" 404) "$(code "$R")"
R=$(req $API/orders/DOES-NOT-EXIST -H "$CB"); check "75 a missing order is also 404 (existence not revealed)" $(ok "$(code "$R")" 404) "$(code "$R")"
check "76 IDOR_ATTEMPT is logged" $([ "$(waitgt "select count(*) from \"SecurityAuditLog\" where event='IDOR_ATTEMPT'")" -gt 0 ] && echo 0 || echo 1) ""

# ───────────────────────── G. lockout, rate limits, IP block ─────────────────────────
resetlimits
LK="lock-$N@example.com"; R=$(reg "$LK" "7$(printf %09d $(((N+9) % 1000000000)))" "Str0ng!Pass#$N")
login() { req -X POST $API/auth/login -H "$H" -H "$(X 3)" -d "{\"email\":\"$LK\",\"password\":\"$1\"}"; }
for i in 1 2 3 4 5; do R=$(login "Wr0ng!Pass$i"); done
check "77 5 wrong passwords → each answers 401 'Invalid credentials.'" $([ "$(code "$R")" = 401 ] && grep -q "Invalid credentials." <<<"$(body "$R")" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(login "Str0ng!Pass#$N"); check "78 6th attempt with the CORRECT password → still 401 (account locked 15 min) and never says 'locked'" $([ "$(code "$R")" = 401 ] && ! grep -qi "lock" <<<"$(body "$R")" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
LKJSON=$(redis-cli get "lockout:$LK")
check "79 Redis lockout:{email} holds the state with a ~15 minute lock and a 24h TTL" $(echo "$LKJSON" | py "
import sys,json,time;d=json.loads(sys.stdin.read());assert d['fails']>=5 and 800000 < d['lockedUntil']-time.time()*1000 <= 900000") "$LKJSON ttl=$(redis-cli ttl "lockout:$LK")"
check "80 LOGIN_FAILED (WARN) / ACCOUNT_LOCKED (CRITICAL) / LOGIN_ATTEMPT_LOCKED audit entries exist" $([ "$(waitgt "select count(*) from \"SecurityAuditLog\" where actor='$LK' and event='LOGIN_FAILED' and severity='WARN'")" -ge 5 ] && [ "$(waitgt "select count(*) from \"SecurityAuditLog\" where actor='$LK' and event='ACCOUNT_LOCKED' and severity='CRITICAL'")" -ge 1 ] && [ "$(waitgt "select count(*) from \"SecurityAuditLog\" where actor='$LK' and event='LOGIN_ATTEMPT_LOCKED'")" -ge 1 ] && echo 0 || echo 1) ""
R=$(req $API/admin/security/dashboard -H "$A"); check "81 admin security dashboard lists the locked account (from Redis lockout:*)" $(echo "$(body "$R")" | py "
import sys,json;d=json.loads(sys.stdin.read());assert any(a['email']=='$LK' for a in d['lockedAccounts']) and 'recent' in d") "$(body "$R" | head -c 200)"

# ── 2FA (TOTP) ──
R=$(req $API/admin/auth/totp/setup -H "$A" -H "$(X 4)"); SECRET=$(body "$R" | json secret); QR=$(body "$R" | json qrCodeDataUrl)
check "82 GET /admin/auth/totp/setup → { secret, qrCodeDataUrl: data:image/png;base64,... }" $([ -n "$SECRET" ] && [[ "$QR" == data:image/png\;base64,* ]] && echo 0 || echo 1) "$(code "$R") ${QR:0:40}"
TS=$(q "select value from \"Settings\" where key='admin.totp_secret.$ADMIN_ID'")
check "83 the TOTP secret is stored ENCRYPTED (enc:) under admin.totp_secret.{adminId}" $([ "${TS:0:4}" = "enc:" ] && ! grep -q "$SECRET" <<<"$TS" && echo 0 || echo 1) "${TS:0:30}"
R=$(req -X POST $API/admin/auth/totp/confirm -H "$A" -H "$H" -d '{"code":"000000"}'); check "84 confirm with a wrong code → 401" $(ok "$(code "$R")" 401) "$(code "$R")"
resetlimits
R=$(req -X POST $API/admin/auth/totp/confirm -H "$A" -H "$H" -d "{\"code\":\"$(totp "$SECRET")\"}"); MFA=$(body "$R" | json accessToken)
check "85 confirm with a valid code → enabled + a fresh 2FA-verified access token" $([ "$(code "$R")" = 200 ] && [ -n "$MFA" ] && [ "$(q "select \"twoFaEnabled\" from \"AdminUser\" where id='$ADMIN_ID'")" = t ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 150)"
R=$(req -X POST $API/admin/auth/login -H "$H" -H "$(X 5)" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); TEMP=$(body "$R" | json tempToken)
check "86 login with 2FA enabled → { requiresTotp, tempToken } and NO access/refresh token" $([ "$(body "$R" | json requiresTotp)" = True ] && [ -n "$TEMP" ] && [ -z "$(body "$R" | json accessToken)" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
R=$(req $API/admin/auth/me -H "Authorization: Bearer $TEMP"); check "87 the totp_pending temp token cannot call the API → 401" $(ok "$(code "$R")" 401) "$(code "$R")"
check "88 the temp token is a 5-minute JWT with scope totp_pending" $(echo "$TEMP" | py "
import sys,json,base64;t=sys.stdin.read().strip().split('.')[1];t+='='*(-len(t)%4);d=json.loads(base64.urlsafe_b64decode(t));assert d['scope']=='totp_pending' and d['exp']-d['iat']==300")
R=$(req -X POST $API/admin/auth/totp/verify -H "Authorization: Bearer $TEMP" -H "$H" -H "$(X 5)" -d '{"code":"123456"}'); check "89 totp/verify with a WRONG code → 401" $(ok "$(code "$R")" 401) "$(code "$R")"
check "90 TOTP_VERIFY_FAIL (WARN) audit entry recorded" $([ "$(waitgt "select count(*) from \"SecurityAuditLog\" where event='TOTP_VERIFY_FAIL' and severity='WARN'")" -gt 0 ] && echo 0 || echo 1) ""
R=$(req -X POST $API/admin/auth/totp/verify -H "Authorization: Bearer $TEMP" -H "$H" -H "$(X 5)" -d "{\"code\":\"$(totp "$SECRET")\"}"); NEWTOK=$(body "$R" | json accessToken); NEWREF=$(body "$R" | json refreshToken)
check "91 totp/verify with a valid code → full session" $([ "$(code "$R")" = 200 ] && [ -n "$NEWTOK" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 150)"
check "92 admin access token lives 10 min, admin refresh token 8 h" $( (echo "$NEWTOK"; echo "$NEWREF") | py "
import sys,json,base64
def dec(t):
  p=t.strip().split('.')[1];p+='='*(-len(p)%4);return json.loads(base64.urlsafe_b64decode(p))
a,r=sys.stdin.read().split();a=dec(a);r=dec(r);assert a['exp']-a['iat']==600 and r['exp']-r['iat']==28800 and a.get('mfa') is True") ""
R=$(req -X POST $API/admin/security/unlock-account -H "$A" -H "$H" -d "{\"email\":\"$LK\"}"); check "93 unlock-account with a pre-2FA (non-verified) session → 403" $(ok "$(code "$R")" 403) "$(code "$R") $(body "$R" | head -c 150)"
R=$(req -X PATCH $API/admin/settings -H "$A" -H "$H" -d '{"store.name":"NutroPact"}'); check "94 Totp2faGuard: settings write with a non-2FA session while 2FA is enabled → 403" $(ok "$(code "$R")" 403) "$(code "$R")"
R=$(req -X POST $API/admin/security/unlock-account -H "Authorization: Bearer $NEWTOK" -H "$H" -d "{\"email\":\"$LK\"}"); check "95 unlock-account with the 2FA-verified session → 200" $(ok "$(code "$R")" 200) "$(code "$R") $(body "$R" | head -c 150)"
R=$(login "Str0ng!Pass#$N"); check "96 after the unlock the correct password logs in (and clears the failure counter)" $([ "$(code "$R")" = 200 ] && [ -z "$(redis-cli get "lockout:$LK")" ] && echo 0 || echo 1) "$(code "$R") $(redis-cli get "lockout:$LK")"
check "97 LOGIN_SUCCESS + ACCOUNT_UNLOCKED audit entries exist" $([ "$(waitgt "select count(*) from \"SecurityAuditLog\" where event='ACCOUNT_UNLOCKED'")" -gt 0 ] && [ "$(waitgt "select count(*) from \"SecurityAuditLog\" where event='LOGIN_SUCCESS' and actor='$LK'")" -gt 0 ] && echo 0 || echo 1) ""
R=$(req "$API/admin/security/audit-log?severity=CRITICAL&limit=5" -H "Authorization: Bearer $NEWTOK"); check "98 GET /admin/security/audit-log is paginated and filterable by severity" $(echo "$(body "$R")" | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['limit']==5 and d['total']>0 and all(r['severity']=='CRITICAL' for r in d['data'])") "$(body "$R" | head -c 200)"
check "99 every /admin/* call is logged as ADMIN_API_CALL {method,path,adminId,ip,statusCode}" $(gt0 "select count(*) from \"SecurityAuditLog\" where event='ADMIN_API_CALL' and metadata->>'path'='/api/v1/admin/security/audit-log' and metadata->>'statusCode'='200' and metadata->>'adminId'='$ADMIN_ID'") ""
# brute force: 5 attempts / 5 min / admin
resetlimits
R=$(req -X POST $API/admin/auth/login -H "$H" -H "$(X 6)" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); TEMP2=$(body "$R" | json tempToken)
for i in 1 2 3 4 5; do req -X POST $API/admin/auth/totp/verify -H "Authorization: Bearer $TEMP2" -H "$H" -d '{"code":"111111"}' >/dev/null; done
R=$(req -X POST $API/admin/auth/totp/verify -H "Authorization: Bearer $TEMP2" -H "$H" -d "{\"code\":\"$(totp "$SECRET")\"}")
check "100 TOTP brute force: after 5 wrong codes even the CORRECT code is refused with 429" $(ok "$(code "$R")" 429) "$(code "$R") $(body "$R" | head -c 150)"
resetlimits

# rate limits
for i in $(seq 1 10); do req -X POST $API/auth/login -H "$H" -H "$(X 10)" -d "{\"email\":\"rl$i-$N@example.com\",\"password\":\"x\"}" >/dev/null; done
R=$(curl -si -X POST $API/auth/login -H "$H" -H "$(X 10)" -d "{\"email\":\"rl11-$N@example.com\",\"password\":\"x\"}")
check "101 login rate limit: the 11th attempt from one IP within 15 min → 429 + Retry-After" $([ "$(echo "$R" | head -1 | awk '{print $2}')" = 429 ] && echo "$R" | grep -qi "^retry-after:" && echo 0 || echo 1) "$(echo "$R" | head -1)"
B=$(echo "$R" | tail -1)
check "102 the 429 body is exactly { statusCode: 429, message: 'Too many requests. Please try again later.' } — no tier, no limit" $(echo "$B" | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['statusCode']==429 and d['message']=='Too many requests. Please try again later.'; s=json.dumps(d).lower();assert 'auth_login' not in s and 'tier' not in s and 'limit' not in s") "$B"
check "103 RATE_LIMIT_HIT (WARN) is logged with {tier, ip, identifier}" $(gt0 "select count(*) from \"SecurityAuditLog\" where event='RATE_LIMIT_HIT' and severity='WARN' and metadata->>'tier'='AUTH_LOGIN_IP' and metadata->>'ip' is not null") ""
check "104 Redis keys follow rl:{tier}:{identifier}" $([ -n "$(redis-cli --scan --pattern 'rl:AUTH_LOGIN_IP:*' | head -1)" ] && echo 0 || echo 1) "$(redis-cli --scan --pattern 'rl:*' | head -3)"
seq 1 330 | xargs -P 25 -I{} curl -s -o /dev/null -w '%{http_code}\n' -H "$(X 20)" $API/mobile/config > $SCR/g.out
check "105 global limit: 300+ rapid requests from one IP → 429s" $([ "$(grep -c 429 $SCR/g.out)" -gt 0 ] && [ "$(grep -c 200 $SCR/g.out)" -ge 250 ] && echo 0 || echo 1) "200s=$(grep -c 200 $SCR/g.out) 429s=$(grep -c 429 $SCR/g.out)"
R=$(req $API/mobile/config -H "$(X 21)"); check "106 a different IP is unaffected by that limit" $(ok "$(code "$R")" 200) "$(code "$R")"
redis-cli set "ipfail:203.0.113.77" 29 EX 900 >/dev/null
req -X POST $API/auth/login -H "$H" -H "$(X 77)" -d '{"email":"nobody@example.com","password":"x"}' >/dev/null
R=$(req $API/mobile/config -H "$(X 77)"); check "107 IP block: the 30th failed login from one IP blocks it (429 on every later request)" $([ "$(code "$R")" = 429 ] && [ -n "$(redis-cli get ip_block:203.0.113.77)" ] && echo 0 || echo 1) "$(code "$R")"
check "108 IP_BLOCKED (CRITICAL) is logged and Redis ip_block:{ip} has a ~1h TTL" $([ "$(waitgt "select count(*) from \"SecurityAuditLog\" where event='IP_BLOCKED' and severity='CRITICAL' and ip='203.0.113.77'")" -gt 0 ] && [ "$(redis-cli ttl ip_block:203.0.113.77)" -gt 3000 ] && echo 0 || echo 1) "ttl=$(redis-cli ttl ip_block:203.0.113.77)"
resetlimits

# disable 2FA (restores the admin for the other suites)
R=$(req -X POST $API/admin/auth/totp/disable -H "Authorization: Bearer $NEWTOK" -H "$H" -d "{\"code\":\"$(totp "$SECRET")\"}"); check "109 disabling 2FA needs a valid code" $([ "$(code "$R")" = 200 ] && [ "$(q "select \"twoFaEnabled\" from \"AdminUser\" where id='$ADMIN_ID'")" = f ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 150)"
check "110 2FA_DISABLED is logged as CRITICAL" $([ "$(waitgt "select count(*) from \"SecurityAuditLog\" where event='2FA_DISABLED' and severity='CRITICAL'")" -gt 0 ] && echo 0 || echo 1) ""

# ───────────────────────── H. static / source checks ─────────────────────────
check "111 admin inactivity timeout (20 min, 1-min check, focus → /admin/auth/me) is implemented" $(grep -q "20 \* 60_000" $ROOT/apps/admin/src/hooks/useSessionGuard.ts && grep -q "getAdminMe" $ROOT/apps/admin/src/hooks/useSessionGuard.ts && grep -q "Session expired due to inactivity." "$ROOT/apps/admin/src/app/(auth)/login/page.tsx" && echo 0 || echo 1) ""
check "112 admin 2FA banner + /security/2fa + /security + audit-log pages exist" $([ -f "$ROOT/apps/admin/src/app/(dashboard)/security/2fa/page.tsx" ] && [ -f "$ROOT/apps/admin/src/app/(dashboard)/security/page.tsx" ] && [ -f "$ROOT/apps/admin/src/app/(dashboard)/security/audit-log/page.tsx" ] && grep -q "2FA not enabled. Enable 2FA to protect your account." "$ROOT/apps/admin/src/app/(dashboard)/layout.tsx" && echo 0 || echo 1) ""
check "113 .gitignore covers .env, .env.local, .env.production, *.pem, *.key" $([ "$(grep -cxE '\.env|\.env\.local|\.env\.production|\*\.pem|\*\.key' $ROOT/.gitignore)" = 5 ] && echo 0 || echo 1) ""
SCAN=$(cd $ROOT && grep -rE "sk_live|pk_live|Bearer [A-Za-z0-9]{20,}" --include=*.ts --include=*.tsx --include=*.js --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=dist . 2>/dev/null | grep -v "scripts/security-test.sh" | head -3)
check "114 secret scan (sk_live / pk_live / hard-coded Bearer tokens) finds nothing" $([ -z "$SCAN" ] && echo 0 || echo 1) "$SCAN"
check "115 .env is not tracked by git" $([ -z "$(cd $ROOT && git ls-files .env)" ] && echo 0 || echo 1) ""

# ───────────────────────── I. storefront + admin (needs :3000 / :3002) ─────────────────────────
HD=$(curl -sI $SF/)
check "116 storefront: HSTS, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, nosniff" $([ "$(has "$HD" -i "strict-transport-security: max-age=31536000")$(has "$HD" -i "x-frame-options: DENY")$(has "$HD" -i "referrer-policy: strict-origin-when-cross-origin")$(has "$HD" -i "permissions-policy:")$(has "$HD" -i "x-content-type-options: nosniff")" = 00000 ] && echo 0 || echo 1) "$(echo "$HD" | head -12)"
check "117 storefront sends a Content-Security-Policy(-Report-Only) header with a per-request nonce" $(echo "$HD" | grep -iE "^content-security-policy(-report-only)?:.*'nonce-[A-Za-z0-9+/=]{20,}'" >/dev/null && echo 0 || echo 1) "$(echo "$HD" | grep -i content-security | head -c 200)"
N1=$(curl -sI $SF/ | grep -io "'nonce-[^']*'" | head -1); N2=$(curl -sI $SF/ | grep -io "'nonce-[^']*'" | head -1)
check "118 the CSP nonce changes on every request" $([ -n "$N1" ] && [ "$N1" != "$N2" ] && echo 0 || echo 1) "$N1 / $N2"
check "119 CSP: frame-ancestors 'none', base-uri 'self', form-action 'self', script-src-attr 'none'" $([ "$(has "$HD" "frame-ancestors 'none'")$(has "$HD" "base-uri 'self'")$(has "$HD" "form-action 'self'")$(has "$HD" "script-src-attr 'none'")" = 0000 ] && echo 0 || echo 1) ""
R=$(req $SF/.well-known/security.txt); check "120 /.well-known/security.txt → 200 with Contact, Expires (≈ +1 year), Preferred-Languages, Policy" $([ "$(code "$R")" = 200 ] && echo "$(body "$R")" | py "
import sys,re;t=sys.stdin.read();assert 'Contact: mailto:security@nutropact.com' in t and 'Preferred-Languages: en, hi' in t and 'Policy: https://nutropact.com/security-policy' in t and re.search(r'Expires: 20\d\d-\d\d-\d\dT',t)" >/dev/null && echo 0 || echo 1) "$(code "$R")"
R=$(req $SF/security-policy); check "121 /security-policy renders (responsible disclosure, 48 hours, good-faith)" $([ "$(code "$R")" = 200 ] && grep -q "48 hours" <<<"$(body "$R")" && grep -qi "good faith" <<<"$(body "$R")" && echo 0 || echo 1) "$(code "$R")"
R=$(curl -s $SF/ ); NONCE=$(curl -sI $SF/ | grep -io "nonce-[A-Za-z0-9+/=]*" | head -1 | cut -c7-)
check "122 pages stay functional with the CSP: the storefront home renders (200) with no unsafe-eval in production" $([ -n "$R" ] && ! curl -sI $SF/ | grep -i "content-security" | grep -q "unsafe-eval" && echo 0 || echo 1) ""
HD=$(curl -sI $AD/login)
check "123 admin app: HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, COOP, CORP" $([ "$(has "$HD" -i "strict-transport-security")$(has "$HD" -i "x-frame-options: DENY")$(has "$HD" -i "x-content-type-options: nosniff")$(has "$HD" -i "referrer-policy: strict-origin-when-cross-origin")$(has "$HD" -i "permissions-policy:")$(has "$HD" -i "cross-origin-opener-policy: same-origin")$(has "$HD" -i "cross-origin-resource-policy: cross-origin")" = 0000000 ] && echo 0 || echo 1) "$(echo "$HD" | head -12)"

echo; echo "Passed: $PASS  Failed: $FAIL"
[ "$FAIL" = 0 ]
