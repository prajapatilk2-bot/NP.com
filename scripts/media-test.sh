#!/usr/bin/env bash
# Media suite: upload validation, SSRF guard on external link, CRUD.
# Needs: API on :3001, DATABASE_URL, psql, python3, bc.
set -euo pipefail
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
[ -z "${DATABASE_URL:-}" ] && { echo "DATABASE_URL required"; exit 1; }
H='Content-Type: application/json'
q() { psql "$DATABASE_URL" -tAc "$1"; }
SCR=$(mktemp -d)

# Login as admin
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}')
A="Authorization: Bearer $(body "$R" | json accessToken)"
check "0 Admin login" $(ok "$(code "$R")" 200) "$(code "$R")"

cleanup() { q "delete from \"Media\" where \"uploadedBy\" is null or \"uploadedBy\" like 'media-test%'" >/dev/null 2>&1 || true; rm -rf "$SCR"; }
trap cleanup EXIT
cleanup
mkdir -p "$SCR"   # cleanup removes $SCR; recreate it before the tests write files there

# ── 1. Upload: reject non-image MIME ──────────────────────────────────────────
echo "fake pdf content" > "$SCR/bad.pdf"
R=$(req -X POST $API/admin/media/upload -H "$A" -F "file=@$SCR/bad.pdf;type=application/pdf")
check "1 Upload rejects non-image/video MIME type → 400" $(ok "$(code "$R")" 400) "$(code "$R") $(body "$R")"

# ── 2. External link: SSRF guard blocks localhost ─────────────────────────────
R=$(req -X POST $API/admin/media/link -H "$A" -H "$H" -d '{"url":"http://localhost/image.jpg"}')
check "2 Link rejects localhost (SSRF) → 400" $(ok "$(code "$R")" 400) "$(code "$R") $(body "$R")"

# ── 3. External link: SSRF guard blocks private IP ───────────────────────────
R=$(req -X POST $API/admin/media/link -H "$A" -H "$H" -d '{"url":"http://192.168.1.1/image.jpg"}')
check "3 Link rejects private IP (SSRF) → 400" $(ok "$(code "$R")" 400) "$(code "$R") $(body "$R")"

# ── 4. External link: SSRF guard blocks non-http scheme ──────────────────────
R=$(req -X POST $API/admin/media/link -H "$A" -H "$H" -d '{"url":"ftp://example.com/image.jpg"}')
check "4 Link rejects ftp:// scheme → 400" $(ok "$(code "$R")" 400) "$(code "$R") $(body "$R")"

# ── 5. List media returns array ───────────────────────────────────────────────
R=$(req $API/admin/media -H "$A")
check "5 GET /admin/media returns 200 with items array" $([ "$(code "$R")" = 200 ] && body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);assert 'items' in d and isinstance(d['items'],list)" 2>/dev/null && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 100)"

# ── 6. Upload: valid image creates Media record ────────────────────────────────
# Generate a minimal 1x1 red PNG (20 bytes)
python3 -c "
import struct,zlib
def make_png():
    sig=b'\x89PNG\r\n\x1a\n'
    def chunk(n,d): c=struct.pack('>I',len(d))+n+d; return c+struct.pack('>I',zlib.crc32(c[4:])&0xffffffff)
    ihdr=chunk(b'IHDR',struct.pack('>IIBBBBB',1,1,8,2,0,0,0))
    idat=chunk(b'IDAT',zlib.compress(b'\x00\xff\x00\x00'))
    iend=chunk(b'IEND',b'')
    return sig+ihdr+idat+iend
open('/tmp/test_1x1.png','wb').write(make_png())
"
if [ -s /tmp/test_1x1.png ]; then
  R=$(req -X POST $API/admin/media/upload -H "$A" -F "file=@/tmp/test_1x1.png;type=image/png")
  MID=$(body "$R" | json id)
  if [ "$(code "$R")" = 503 ]; then
    # No Cloudinary credentials in this environment: the contract is a clean 503 with no disk fallback, and nothing is stored.
    check "6 Upload with Cloudinary unconfigured → 503 and no Media row created (real upload checks need CLOUDINARY_* / Admin → Integrations)" $([ -z "$MID" ] && [ "$(q "select count(*) from \"Media\" where \"uploadedBy\" like 'media-test%' and source='UPLOAD'")" = 0 ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
  else
    check "6 Upload 1×1 PNG → 200/201, returns id+url" $([ "$(code "$R")" = 201 ] || [ "$(code "$R")" = 200 ] && [ -n "$MID" ] && body "$R" | json url | grep -q "^http" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
  fi

  # ── 7. Media appears in list ────────────────────────────────────────────────
  if [ -n "$MID" ]; then
    R=$(req $API/admin/media -H "$A")
    check "7 Uploaded item appears in list" $(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print(0 if any(x['id']=='$MID' for x in d['items']) else 1)" 2>/dev/null || echo 1) "id=$MID not in list"

    # ── 8. Update meta ──────────────────────────────────────────────────────
    R=$(req -X POST $API/admin/media/$MID/meta -H "$A" -H "$H" -d '{"alt":"Test image","focalX":0.3,"focalY":0.7}')
    check "8 PATCH /admin/media/:id/meta → 200, alt updated" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json alt)" = "Test image" ] && echo 0 || echo 1) "$(code "$R") $(body "$R")"

    # ── 9. Delete ───────────────────────────────────────────────────────────
    R=$(req -X DELETE $API/admin/media/$MID -H "$A")
    check "9 DELETE /admin/media/:id → 200, deleted:true" $([ "$(code "$R")" = 200 ] && body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);assert d.get('deleted')==True" 2>/dev/null && echo 0 || echo 1) "$(code "$R") $(body "$R")"
  fi
  rm -f /tmp/test_1x1.png
else
  check "6 Upload 1×1 PNG (python3 available)" 1 "python3 not available to generate test image"
fi

# ── Phase A: meta DTO, library search, tablet image, delete guard, coverage report ─────────────────────────────
N=$(date +%s)
MA="mta_img_$N"; MV="mta_vid_$N"; MT="mta_tab_$N"
q "insert into \"Media\"(id,kind,source,url,width,height,alt,\"uploadedBy\") values ('$MA','IMAGE','EXTERNAL','https://cdn.example.com/a-$N.jpg',800,600,'Needle-$N','media-test-A')" >/dev/null
q "insert into \"Media\"(id,kind,source,url,\"uploadedBy\") values ('$MV','VIDEO','EXTERNAL','https://cdn.example.com/v-$N.mp4','media-test-A')" >/dev/null
q "insert into \"Media\"(id,kind,source,url,\"uploadedBy\") values ('$MT','IMAGE','EXTERNAL','https://cdn.example.com/t-$N.jpg','media-test-A')" >/dev/null
check "A0 test media rows inserted" $(ok "$(q "select count(*) from \"Media\" where id in ('$MA','$MV','$MT')")" 3) "rows missing"

# meta: alt + focal + poster + playback persist
R=$(req -X POST $API/admin/media/$MV/meta -H "$A" -H "$H" -d "{\"alt\":\"Clip\",\"posterUrl\":\"https://cdn.example.com/p-$N.jpg\",\"playback\":{\"autoplay\":false,\"loop\":true,\"muted\":true}}")
check "A1 meta saves poster + playback on a video" $([ "$(code "$R")" = 200 ] && [ "$(q "select \"posterUrl\" from \"Media\" where id='$MV'")" = "https://cdn.example.com/p-$N.jpg" ] && [ "$(q "select playback->>'autoplay' from \"Media\" where id='$MV'")" = "false" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/media/$MA/meta -H "$A" -H "$H" -d '{"focalX":0.25,"focalY":0.75}')
check "A2 meta saves the focal point" $([ "$(code "$R")" = 200 ] && [ "$(q "select \"focalX\"||','||\"focalY\" from \"Media\" where id='$MA'")" = "0.25,0.75" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/media/$MA/meta -H "$A" -H "$H" -d '{"focalX":1.5}')
check "A3 focal point outside 0..1 is rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/admin/media/$MA/meta -H "$A" -H "$H" -d '{"url":"https://evil.example.com/x.jpg"}')
check "A4 meta cannot overwrite other columns such as url (400, unchanged)" $([ "$(code "$R")" = 400 ] && [ "$(q "select url from \"Media\" where id='$MA'")" = "https://cdn.example.com/a-$N.jpg" ] && echo 0 || echo 1) "$(code "$R") url=$(q "select url from \"Media\" where id='$MA'")"
R=$(req -X POST $API/admin/media/$MV/meta -H "$A" -H "$H" -d '{"posterUrl":"javascript:alert(1)"}')
check "A5 non-http(s) poster URL is rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/admin/media/$MV/meta -H "$A" -H "$H" -d '{"playback":null}')
check "A6 playback can be cleared with null" $([ "$(code "$R")" = 200 ] && [ "$(q "select count(*) from \"Media\" where id='$MV' and playback is null")" = 1 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req -X POST $API/admin/media/does-not-exist/meta -H "$A" -H "$H" -d '{"alt":"x"}')
check "A7 meta on an unknown id is 404" $(ok "$(code "$R")" 404) "$(code "$R")"

# library search + kind filter
R=$(req "$API/admin/media?q=Needle-$N" -H "$A")
check "A8 library search by alt text finds exactly the matching item" $([ "$(body "$R" | json total)" = 1 ] && [ "$(body "$R" | json items.0.id)" = "$MA" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
R=$(req "$API/admin/media?q=no-such-needle-$N" -H "$A")
check "A9 library search with no match returns 0 items" $(ok "$(body "$R" | json total)" 0) "$(body "$R" | head -c 200)"
R=$(req "$API/admin/media?kind=VIDEO&q=v-$N" -H "$A")
check "A10 library kind filter + search returns only the video" $([ "$(body "$R" | json total)" = 1 ] && [ "$(body "$R" | json items.0.kind)" = VIDEO ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"

# banner: tablet image round-trip, public API, FK delete guard
R=$(req -X POST $API/admin/cms/banners -H "$A" -H "$H" -d "{\"name\":\"MTA banner $N\",\"imageUrl\":\"https://cdn.example.com/d-$N.jpg\",\"tabletImageUrl\":\"https://cdn.example.com/t-$N.jpg\",\"tabletImageMediaId\":\"$MT\",\"isActive\":true}")
BID=$(body "$R" | json id)
check "A11 banner accepts a tablet image + media link" $([ "$(code "$R")" = 201 ] && [ -n "$BID" ] && [ "$(body "$R" | json tabletImageMediaId)" = "$MT" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 250)"
R=$(req "$API/cms/banners")
check "A12 public banners include tabletImageMedia" $(body "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);b=[x for x in d if x['id']=='$BID'];print(0 if b and b[0].get('tabletImageMedia') and b[0]['tabletImageMedia']['id']=='$MT' and b[0]['tabletImageUrl'] else 1)" 2>/dev/null || echo 1) "$(body "$R" | head -c 200)"
R=$(req -X DELETE $API/admin/media/$MT -H "$A")
check "A13 media used as a banner tablet image cannot be deleted (400)" $(ok "$(code "$R")" 400) "$(code "$R")"

# coverage report (read-only): the banner above has a URL but no desktop Media record
OUT=$(DATABASE_URL="$DATABASE_URL" bash "$(dirname "$0")/media-coverage-report.sh" --json 2>&1 | tail -n1)
check "A14 coverage report counts URL-only banner images" $(python3 -c "import json,sys
d=json.loads(sys.argv[1]); r={x['source']:x for x in d['rows']}
print(0 if r['Banner.imageUrl (desktop)']['missing']>=1 and d['totalLackingMediaRecord']>=1 and r['Banner.tabletImageUrl']['withMedia']>=1 else 1)" "$OUT" 2>/dev/null || echo 1) "$OUT"
OUT2=$(DATABASE_URL="$DATABASE_URL" bash "$(dirname "$0")/media-coverage-report.sh" --fail-on-missing >/dev/null 2>&1; echo $?)
check "A15 coverage report --fail-on-missing exits 2 while images lack a Media record" $(ok "$OUT2" 2) "exit=$OUT2"
BEFORE=$(q "select count(*) from \"Media\"")
DATABASE_URL="$DATABASE_URL" bash "$(dirname "$0")/media-coverage-report.sh" >/dev/null 2>&1
check "A16 coverage report is read-only (Media row count unchanged)" $(ok "$(q "select count(*) from \"Media\"")" "$BEFORE") "changed"

req -X DELETE $API/admin/cms/banners/$BID -H "$A" >/dev/null
R=$(req -X DELETE $API/admin/media/$MT -H "$A")
check "A17 once the banner is gone the media can be deleted" $(ok "$(code "$R")" 200) "$(code "$R")"
q "delete from \"Media\" where id in ('$MA','$MV','$MT')" >/dev/null

echo ""
echo "Media suite: $PASS passed, $FAIL failed."
[ "$FAIL" = 0 ]
