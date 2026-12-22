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

# ── Block media: Media records, legacy ids, ResponsiveMedia ───────────────────
SF=${SF:-http://localhost:3000}
MID="tmedia_$N"; LEG="legacy/test_$N"; LMID="tmedialeg_$N"
q "insert into \"Media\"(id,kind,source,url,width,height,\"blurDataUrl\",variants,alt) values ('$MID','IMAGE','EXTERNAL','https://cdn.example.com/$N.jpg',1200,800,'data:image/jpeg;base64,AAAA','[{\"w\":480,\"url\":\"https://cdn.example.com/$N-480.avif\",\"format\":\"avif\"},{\"w\":480,\"url\":\"https://cdn.example.com/$N-480.webp\",\"format\":\"webp\"}]','Test alt')" >/dev/null
q "insert into \"Media\"(id,kind,source,\"storageKey\",url) values ('$LMID','IMAGE','UPLOAD','$LEG','https://res.cloudinary.com/demo/image/upload/$LEG.jpg')" >/dev/null
check "24 test Media rows inserted" $(ok "$(q "select count(*) from \"Media\" where id in ('$MID','$LMID')")" 2) "media rows missing"

MBLOCKS=$(python3 -c "import json,sys
n=sys.argv[1]
print(json.dumps([
 {'id':'m1','type':'image','props':{'mediaId':'tmedia_'+n,'externalUrl':'https://cdn.example.com/'+n+'.jpg','altText':'x'}},
 {'id':'m2','type':'image','props':{'mediaId':'legacy/test_'+n,'externalUrl':'https://res.cloudinary.com/demo/image/upload/legacy/test_'+n+'.jpg'}},
 {'id':'m3','type':'image','props':{'mediaId':'nope_'+n,'externalUrl':'https://cdn.example.com/fallback.jpg'}},
]))" "$N")
R=$(req -X PUT "$API/admin/products/$PID/sections/$SID" -H "$H" -H "$A" -d "{\"title\":\"Media Test\",\"blocks\":$MBLOCKS}")
check "25 save blocks with media refs returns 200" $(ok "$(code "$R")" 200) "$(code "$R") $(body "$R" | head -c 200)"
check "26 Media record id is kept as-is" $(ok "$(body "$R" | json blocks.0.props.mediaId)" "$MID") "$(body "$R" | json blocks.0.props.mediaId)"
check "27 legacy Cloudinary id is rewritten to the Media record id" $(ok "$(body "$R" | json blocks.1.props.mediaId)" "$LMID") "$(body "$R" | json blocks.1.props.mediaId)"
check "28 unknown id is dropped but externalUrl kept" $([ -z "$(body "$R" | json blocks.2.props.mediaId)" ] && [ "$(body "$R" | json blocks.2.props.externalUrl)" = "https://cdn.example.com/fallback.jpg" ] && echo 0 || echo 1) "$(body "$R" | json blocks.2.props)"

R=$(req "$API/products/$PID/sections")
PUBMEDIA=$(body "$R" | python3 -c "import sys,json
d=[s for s in json.load(sys.stdin) if s['id']=='$SID'][0]['media']
m=d.get('$MID',{})
print(len(m.get('variants') or []), m.get('width'), m.get('url'), '$LMID' in d)")
check "29 public sections carry the media map with variants/dimensions" $(ok "$PUBMEDIA" "2 1200 https://cdn.example.com/$N.jpg True") "$PUBMEDIA"

PT=$(body "$(req "$API/admin/products/$PID/sections/$SID/preview-token" -H "$A")" | json token)
if curl -s -m 5 -o /dev/null "$SF/"; then
  HTML=$(curl -s -m 60 "$SF/preview/section/$PT")
  check "30 storefront renders block image through ResponsiveMedia (<picture> + AVIF/WebP srcset)" $(grep -q "<picture>" <<<"$HTML" && grep -q "image/avif" <<<"$HTML" && grep -q "$N-480.avif 480w" <<<"$HTML" && grep -q "$N-480.webp 480w" <<<"$HTML" && echo 0 || echo 1) "no responsive markup"
  check "31 unresolved reference still renders via externalUrl fallback" $(grep -q "cdn.example.com/fallback.jpg" <<<"$HTML" && echo 0 || echo 1) "fallback image missing"
else
  echo "SKIP  30/31 storefront not running on $SF"
fi

R=$(req -X DELETE "$API/admin/media/$MID" -H "$A")
check "32 deleting Media referenced by a block is refused (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X PUT "$API/admin/products/$PID/sections/$SID" -H "$H" -H "$A" -d '{"title":"Media Test","blocks":[]}')
R=$(req -X DELETE "$API/admin/media/$MID" -H "$A")
check "33 Media can be deleted once no block references it" $(ok "$(code "$R")" 200) "$(code "$R")"

# ── Legacy data migration (scripts/backfill-block-media.sh) ───────────────────
LSEC="legsec_$N"; LP="legacy/mig_$N"
LBLOCKS="[{\"id\":\"l1\",\"type\":\"image\",\"props\":{\"mediaId\":\"$LP\",\"externalUrl\":\"https://res.cloudinary.com/demo/image/upload/$LP.jpg\",\"width\":\"full\"}},{\"id\":\"l2\",\"type\":\"image\",\"props\":{\"mediaId\":\"ghost_$N\",\"width\":\"full\"}},{\"id\":\"l3\",\"type\":\"image\",\"props\":{\"mediaId\":\"$LMID\",\"width\":\"full\"}}]"
q "insert into \"ProductSection\"(id,\"productId\",title,blocks,\"updatedAt\",\"isVisible\") values ('$LSEC','$PID','Legacy','$LBLOCKS'::jsonb,now(),false)" >/dev/null
MIG="$(dirname "$0")/backfill-block-media.sh"
OUT=$(DATABASE_URL="$DATABASE_URL" bash "$MIG" --dry-run 2>&1)
check "34 dry run reports the legacy reference and changes nothing" $(grep -q "would create" <<<"$OUT" && [ "$(q "select count(*) from \"ProductSection\" where id='$LSEC' and blocks::text like '%$LP%'")" = 1 ] && [ "$(q "select count(*) from \"Media\" where \"storageKey\"='$LP'")" = 0 ] && echo 0 || echo 1) "$OUT"
OUT=$(DATABASE_URL="$DATABASE_URL" bash "$MIG" 2>&1)
NEWID=$(q "select id from \"Media\" where \"storageKey\"='$LP'")
check "35 migration creates a Media record for the legacy Cloudinary id" $([ -n "$NEWID" ] && [ "$(q "select source from \"Media\" where id='$NEWID'")" = UPLOAD ] && echo 0 || echo 1) "$OUT"
MB=$(q "select blocks::text from \"ProductSection\" where id='$LSEC'")
check "36 section blocks now reference the Media id (legacy id gone, ghost dropped, existing id kept)" $(python3 -c "import json,sys
b=json.loads(sys.argv[1]); p=[x['props'] for x in b]
print(0 if p[0].get('mediaId')==sys.argv[2] and 'mediaId' not in p[1] and p[2].get('mediaId')==sys.argv[3] else 1)" "$MB" "$NEWID" "$LMID") "$MB"
OUT=$(DATABASE_URL="$DATABASE_URL" bash "$MIG" 2>&1)
check "37 migration is idempotent (second run changes 0 rows)" $(grep -q '"rowsChanged":0' <<<"$OUT" && echo 0 || echo 1) "$OUT"
q "delete from \"ProductSection\" where id='$LSEC'" >/dev/null
q "delete from \"Media\" where id in ('$MID','$LMID','$NEWID')" >/dev/null

# ── Phase A: copy sections between products, products by ids, render-side HTML sanitising ─────────────────────
PID2=$(q "select id from \"Product\" where id <> '$PID' and \"isActive\" order by \"createdAt\" limit 1")
check "40 a second active product exists for copy tests" $([ -n "$PID2" ] && echo 0 || echo 1) "seed has only one product"
if [ -n "$PID2" ]; then
  mk() { body "$(req -X POST "$API/admin/products/$1/sections" -H "$H" -H "$A" -d "$2")" | json id; }
  CB='[{"id":"c1","type":"heading","props":{"text":"Copied heading","level":"h2","align":"left"}}]'
  CS1=$(mk "$PID" "{\"title\":\"Copy A $N\",\"anchorSlug\":\"copy-a-$N\",\"blocks\":$CB}")
  CS2=$(mk "$PID" "{\"title\":\"Copy B $N\",\"bgColor\":\"#f5f5f5\",\"blocks\":$CB}")
  req -X PUT "$API/admin/products/$PID/sections/$CS1/draft" -H "$H" -H "$A" -d "{\"title\":\"Copy A draft $N\",\"blocks\":$CB}" >/dev/null
  CDRAFT=$(q "select id from \"ProductSection\" where \"draftOf\"='$CS1'")
  BEFORE2=$(q "select count(*) from \"ProductSection\" where \"productId\"='$PID2'")

  R=$(req -X POST "$API/admin/products/$PID2/sections/copy" -H "$H" -H "$A" -d "{\"fromProductId\":\"$PID\",\"sectionIds\":[\"$CS2\",\"$CS1\"]}")
  check "41 copy returns 201 with both sections" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | python3 -c "import sys,json;print(len(json.load(sys.stdin)))")" = 2 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
  check "42 copies keep source order, titles, colour and blocks" $(body "$R" | python3 -c "import sys,json
d=json.load(sys.stdin)
print(0 if [x['title'] for x in d]==['Copy A $N','Copy B $N'] and d[1]['bgColor']=='#f5f5f5' and d[0]['blocks'][0]['props']['text']=='Copied heading' and d[0]['sortOrder']<d[1]['sortOrder'] and all(x['productId']=='$PID2' and x['draftOf'] is None for x in d) else 1)" 2>/dev/null || echo 1) "$(body "$R" | head -c 300)"
  check "43 copies land after the target's existing sections" $(ok "$(q "select count(*) from \"ProductSection\" where \"productId\"='$PID2'")" "$((BEFORE2 + 2))") "count"
  check "44 the source product is untouched" $(ok "$(q "select count(*) from \"ProductSection\" where \"productId\"='$PID' and id in ('$CS1','$CS2')")" 2) "source changed"
  check "45 the source draft was NOT copied" $(ok "$(q "select count(*) from \"ProductSection\" where \"productId\"='$PID2' and title like 'Copy A draft%'")" 0) "draft copied"

  R=$(req -X POST "$API/admin/products/$PID2/sections/copy" -H "$H" -H "$A" -d "{\"fromProductId\":\"$PID\",\"sectionIds\":[\"$CS1\"]}")
  check "46 copying again de-duplicates the anchor (copy-a-$N-2)" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | json 0.anchorSlug)" = "copy-a-$N-2" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"

  CNT=$(q "select count(*) from \"ProductSection\" where \"productId\"='$PID2'")
  R=$(req -X POST "$API/admin/products/$PID/sections/copy" -H "$H" -H "$A" -d "{\"fromProductId\":\"$PID\",\"sectionIds\":[\"$CS1\"]}")
  check "47 copying a product onto itself is rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
  R=$(req -X POST "$API/admin/products/$PID2/sections/copy" -H "$H" -H "$A" -d "{\"fromProductId\":\"$PID\",\"sectionIds\":[\"$CS1\",\"nope_$N\"]}")
  check "48 one unknown section id fails the whole copy (404, nothing created)" $([ "$(code "$R")" = 404 ] && [ "$(q "select count(*) from \"ProductSection\" where \"productId\"='$PID2'")" = "$CNT" ] && echo 0 || echo 1) "$(code "$R")"
  R=$(req -X POST "$API/admin/products/$PID2/sections/copy" -H "$H" -H "$A" -d "{\"fromProductId\":\"$PID\",\"sectionIds\":[\"$CDRAFT\"]}")
  check "49 a draft row cannot be used as a copy source (404)" $(ok "$(code "$R")" 404) "$(code "$R")"
  R=$(req -X POST "$API/admin/products/$PID2/sections/copy" -H "$H" -H "$A" -d "{\"fromProductId\":\"$PID\",\"sectionIds\":[]}")
  check "50 an empty selection is rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
  R=$(req -X POST "$API/admin/products/$PID2/sections/copy" -d "{\"fromProductId\":\"$PID\",\"sectionIds\":[\"$CS1\"]}" -H "$H")
  check "51 copy requires admin auth (401)" $(ok "$(code "$R")" 401) "$(code "$R")"
  q "delete from \"ProductSection\" where \"productId\"='$PID2' and title like 'Copy %$N%'" >/dev/null
  q "delete from \"ProductSection\" where \"productId\"='$PID' and title like 'Copy %$N%'" >/dev/null

  # products by ids (product carousel block)
  R=$(req "$API/products/by-ids?ids=$PID2,$PID,bogus_$N")
  check "52 by-ids returns only existing active products, in the order asked" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | python3 -c "import sys,json;print(','.join(p['id'] for p in json.load(sys.stdin)))")" = "$PID2,$PID" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
  q "update \"Product\" set \"isActive\"=false where id='$PID2'" >/dev/null
  R=$(req "$API/products/by-ids?ids=$PID2")
  check "53 by-ids skips inactive products" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | python3 -c "import sys,json;print(len(json.load(sys.stdin)))")" = 0 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 100)"
  q "update \"Product\" set \"isActive\"=true where id='$PID2'" >/dev/null
  R=$(req "$API/products/by-ids?ids=a%20b")
  check "54 by-ids rejects malformed ids (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
  TOOMANY=$(python3 -c "print(','.join('p%d'%i for i in range(21)))")
  R=$(req "$API/products/by-ids?ids=$TOOMANY")
  check "55 by-ids rejects more than 20 ids (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
fi

# Render-side sanitising: raw HTML that bypassed save-time cleaning (older rows, direct DB writes) must still be neutralised on the storefront.
RAWID="rawhtml_$N"
RAWBLOCKS='[{"id":"h1","type":"html","props":{"html":"<p class=\"ok\">SAFE-TEXT</p><script>window.__pwned=1</script><img src=x onerror=\"alert(1)\"><a href=\"javascript:alert(2)\">jslink</a><iframe src=\"https://evil.example.com\"></iframe>","superAdminOnly":true}},{"id":"h2","type":"richText","props":{"html":"<p>RICH-OK</p><script>window.__pwned2=1</script><a href=\"https://example.com\" onclick=\"alert(3)\">fine</a>"}}]'
q "insert into \"ProductSection\"(id,\"productId\",title,blocks,\"updatedAt\",\"isVisible\") values ('$RAWID','$PID','Raw html $N','$RAWBLOCKS'::jsonb,now(),false)" >/dev/null
RPT=$(body "$(req "$API/admin/products/$PID/sections/$RAWID/preview-token" -H "$A")" | json token)
if curl -s -m 5 -o /dev/null "$SF/"; then
  RHTML=$(curl -s -m 60 "$SF/preview/section/$RPT")
  check "56 raw HTML block: safe text survives on the storefront" $(grep -q "SAFE-TEXT" <<<"$RHTML" && grep -q "RICH-OK" <<<"$RHTML" && echo 0 || echo 1) "safe text missing"
  check "57 raw HTML block: <script>, onerror, onclick, javascript: and <iframe> are stripped at render" $(! grep -qiE "window\.__pwned|onerror=|onclick=|href=\"javascript:|<iframe" <<<"$RHTML" && echo 0 || echo 1) "$(grep -oiE "window\.__pwned[0-9]*|onerror=|onclick=|javascript:[a-z]+|<iframe" <<<"$RHTML" | sort -u | tr '\n' ' ')"
else
  echo "SKIP  56/57 storefront not running on $SF"
fi
q "delete from \"ProductSection\" where id='$RAWID'" >/dev/null

# ── Cleanup ───────────────────────────────────────────────────────────────────
req -X DELETE "$API/admin/products/$PID/sections/$SID" -H "$A" > /dev/null

echo
echo "Passed: $PASS  Failed: $FAIL"
[ "$FAIL" = 0 ]
