#!/usr/bin/env bash
# Product-sections API test — covers CRUD, block sanitisation (XSS), draft/publish, and templates.
# Requires the API on :3001 against a seeded database.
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
H='Content-Type: application/json'
N=$(date +%s)

q() { psql -tA "${DATABASE_URL:-postgres://nutropact:nutropact@localhost:5432/nutropact}" -c "$1" 2>/dev/null; }

# ── auth ──────────────────────────────────────────────────────────────────────
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}')
A="Authorization: Bearer $(body "$R" | json accessToken)"
check "auth: admin login succeeds" $(ok "$(code "$R")" 200) "$(code "$R")"

PID=$(q "select id from \"Product\" where slug='nutropact-whey-protein-gold'")
check "seed: product exists" $([ -n "$PID" ] && echo 0 || echo 1) "product not found"
[ -z "$PID" ] && { echo "Cannot continue — seed product missing"; exit 1; }

# ── CRUD ──────────────────────────────────────────────────────────────────────
BLOCKS='[{"id":"b1","type":"heading","props":{"text":"Hello World","level":"h2","align":"left"}}]'
R=$(req -X POST "$API/admin/products/$PID/sections" -H "$H" -H "$A" \
  -d "{\"title\":\"Test Section $N\",\"blocks\":$BLOCKS}")
SID=$(body "$R" | json id)
check "1 create section returns 201 with id" $([ "$(code "$R")" = 201 ] && [ -n "$SID" ] && echo 0 || echo 1) "$(code "$R") $SID"

R=$(req "$API/admin/products/$PID/sections" -H "$A")
FOUND=$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(any(s['id']=='$SID' for s in d))")
check "2 section appears in admin list" $(ok "$FOUND" "True") "$FOUND"

R=$(req -X PUT "$API/admin/products/$PID/sections/$SID" -H "$H" -H "$A" \
  -d '{"title":"Updated Title"}')
check "3 update section returns 200" $(ok "$(code "$R")" 200) "$(code "$R")"
TITLE=$(body "$R" | json title)
check "3b updated title is reflected" $(ok "$TITLE" "Updated Title") "$TITLE"

# ── XSS sanitisation ─────────────────────────────────────────────────────────
# richText block: <script> tag + onerror attribute must be stripped at write time

XSS_PAYLOAD='<p onclick="alert(1)">Hello <script>alert(2)<\/script> <img src=x onerror=alert(3)> <a href="javascript:void(0)">click</a></p>'
RBLOCKS=$(python3 -c "import json,sys
payload = sys.argv[1]
blocks = [{'id':'xss1','type':'richText','props':{'html':payload}}]
print(json.dumps(blocks))" "$XSS_PAYLOAD")

R=$(req -X PUT "$API/admin/products/$PID/sections/$SID" -H "$H" -H "$A" \
  -d "{\"title\":\"XSS Test\",\"blocks\":$RBLOCKS}")
check "4 richText XSS payload saves (200)" $(ok "$(code "$R")" 200) "$(code "$R") $(body "$R" | head -c 200)"

# Retrieve and check stored HTML
STORED=$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['blocks'][0]['props']['html'])" 2>/dev/null)

# Must NOT contain script tag, onerror, or onclick
HAS_SCRIPT=$(echo "$STORED" | grep -ci '<script' || true)
HAS_ONERROR=$(echo "$STORED" | grep -ci 'onerror' || true)
HAS_ONCLICK=$(echo "$STORED" | grep -ci 'onclick' || true)
HAS_JSURL=$(echo "$STORED" | grep -ci 'javascript:' || true)

check "5 <script> tag removed from stored richText" $([ -n "$STORED" ] && [ "$HAS_SCRIPT" = 0 ] && echo 0 || echo 1) "script count=$HAS_SCRIPT stored=$STORED"
check "6 onerror= attribute removed from stored richText" $([ -n "$STORED" ] && [ "$HAS_ONERROR" = 0 ] && echo 0 || echo 1) "onerror count=$HAS_ONERROR stored=$STORED"
check "7 onclick= attribute removed from stored richText" $([ -n "$STORED" ] && [ "$HAS_ONCLICK" = 0 ] && echo 0 || echo 1) "onclick count=$HAS_ONCLICK stored=$STORED"
check "8 javascript: href removed from stored richText" $([ -n "$STORED" ] && [ "$HAS_JSURL" = 0 ] && echo 0 || echo 1) "jsurl count=$HAS_JSURL stored=$STORED"

# Text content must survive (not empty)
HAS_HELLO=$(echo "$STORED" | grep -ci 'Hello' || true)
check "9 safe text content survives sanitisation" $([ "$HAS_HELLO" -ge 1 ] && echo 0 || echo 1) "hello count=$HAS_HELLO stored=$STORED"

# html block with superAdminOnly=true: script tag also stripped
HTML_PAYLOAD='<div><script>alert("xss")<\/script><p class="safe">content</p></div>'
HBLOCKS=$(python3 -c "import json,sys
blocks = [{'id':'html1','type':'html','props':{'html':sys.argv[1],'superAdminOnly':True}}]
print(json.dumps(blocks))" "$HTML_PAYLOAD")

R=$(req -X PUT "$API/admin/products/$PID/sections/$SID" -H "$H" -H "$A" \
  -d "{\"title\":\"XSS Test\",\"blocks\":$HBLOCKS}")
check "10 html block XSS payload saves (200)" $(ok "$(code "$R")" 200) "$(code "$R")"
HSTORED=$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['blocks'][0]['props']['html'])" 2>/dev/null)
HAS_HSCRIPT=$(echo "$HSTORED" | grep -ci '<script' || true)
check "11 <script> tag removed from html block" $([ -n "$HSTORED" ] && [ "$HAS_HSCRIPT" = 0 ] && echo 0 || echo 1) "script count=$HAS_HSCRIPT stored=$HSTORED"

# ── Draft/publish ─────────────────────────────────────────────────────────────
# Reset blocks to something clean first
R=$(req -X PUT "$API/admin/products/$PID/sections/$SID" -H "$H" -H "$A" \
  -d "{\"title\":\"Reset\",\"blocks\":$BLOCKS}")
check "12 reset section blocks (200)" $(ok "$(code "$R")" 200) "$(code "$R")"

DRAFT_BLOCKS='[{"id":"d1","type":"richText","props":{"html":"<p>Draft content</p>"}}]'
R=$(req -X PUT "$API/admin/products/$PID/sections/$SID/draft" -H "$H" -H "$A" \
  -d "{\"title\":\"Draft Title\",\"blocks\":$DRAFT_BLOCKS}")
check "13 save draft returns 200" $(ok "$(code "$R")" 200) "$(code "$R")"
DRAFT_ID=$(body "$R" | json id)
DRAFT_OF=$(body "$R" | json draftOf)
check "13b draft has draftOf=$SID" $(ok "$DRAFT_OF" "$SID") "$DRAFT_OF"

# Draft must NOT appear in public listing
R=$(req "$API/products/$PID/sections")
DRAFT_PUBLIC=$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(any(s.get('id')=='$DRAFT_ID' for s in d))")
check "14 draft does not appear in public listing" $(ok "$DRAFT_PUBLIC" "False") "$DRAFT_PUBLIC"

R=$(req -X POST "$API/admin/products/$PID/sections/$SID/publish" -H "$H" -H "$A")
check "15 publish draft returns 201" $(ok "$(code "$R")" 201) "$(code "$R")"
LIVE_TITLE=$(body "$R" | json title)
check "15b published title is 'Draft Title'" $(ok "$LIVE_TITLE" "Draft Title") "$LIVE_TITLE"

# After publish the draft row should be gone
DRAFT_REMAINS=$(q "select count(*) from \"ProductSection\" where id='$DRAFT_ID'")
check "16 draft row deleted after publish" $(ok "$DRAFT_REMAINS" "0") "draft_remains=$DRAFT_REMAINS"

# ── Templates ─────────────────────────────────────────────────────────────────
R=$(req -X POST "$API/admin/section-templates" -H "$H" -H "$A" \
  -d "{\"name\":\"Test Template $N\",\"blocks\":$BLOCKS}")
TID=$(body "$R" | json id)
check "17 create template returns 201 with id" $([ "$(code "$R")" = 201 ] && [ -n "$TID" ] && echo 0 || echo 1) "$(code "$R") $TID"

R=$(req "$API/admin/section-templates" -H "$A")
TFOUND=$(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(any(t['id']=='$TID' for t in d))")
check "18 template appears in list" $(ok "$TFOUND" "True") "$TFOUND"

R=$(req -X DELETE "$API/admin/section-templates/$TID" -H "$A")
check "19 delete template returns 200" $(ok "$(code "$R")" 200) "$(code "$R")"

# ── Signed preview token ──────────────────────────────────────────────────────
R=$(req "$API/admin/products/$PID/sections/$SID/preview-token" -H "$A")
PTOKEN=$(body "$R" | json token)
check "20 preview-token issued for admin" $([ "$(code "$R")" = 200 ] && [ -n "$PTOKEN" ] && echo 0 || echo 1) "$(code "$R")"
R=$(req "$API/product-sections/preview/$PTOKEN")
check "21 valid preview token returns the section" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json id)" = "$SID" ] && echo 0 || echo 1) "$(code "$R")"
R=$(req "$API/product-sections/preview/${PTOKEN%?}x")
check "22 tampered preview token rejected (401)" $(ok "$(code "$R")" 401) "$(code "$R")"
R=$(req "$API/admin/products/$PID/sections/$SID/preview-token")
check "23 preview-token requires admin auth" $([ "$(code "$R")" = 401 ] && echo 0 || echo 1) "$(code "$R")"

# ── Cleanup ───────────────────────────────────────────────────────────────────
req -X DELETE "$API/admin/products/$PID/sections/$SID" -H "$A" > /dev/null

echo
echo "Passed: $PASS  Failed: $FAIL"
[ "$FAIL" = 0 ]
