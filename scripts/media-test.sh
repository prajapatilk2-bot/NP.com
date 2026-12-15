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
  check "6 Upload 1×1 PNG → 200/201, returns id+url" $([ "$(code "$R")" = 201 ] || [ "$(code "$R")" = 200 ] && [ -n "$MID" ] && body "$R" | json url | grep -q "^http" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"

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

echo ""
echo "Media suite: $PASS passed, $FAIL failed."
[ "$FAIL" = 0 ]
