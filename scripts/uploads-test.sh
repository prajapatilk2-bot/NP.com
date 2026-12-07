#!/usr/bin/env bash
# Uploads suite: auth, folder allow-list, magic-byte type check, size/limits, "unconfigured → 503", and (if CLOUDINARY_* are set) a real upload.
API=${API:-http://localhost:3001/api/v1}; PASS=0; FAIL=0
check() { if [ "$2" = 0 ]; then PASS=$((PASS+1)); echo "PASS  $1"; else FAIL=$((FAIL+1)); echo "FAIL  $1 :: $3"; fi; }
J() { python3 -c "import sys,json
try: print(json.load(sys.stdin).get(sys.argv[1],''))
except Exception: print('')" "$1"; }
D=$(mktemp -d); trap 'rm -rf $D' EXIT
python3 - "$D" <<'P'
import sys,struct,zlib
d=sys.argv[1]
def png():
    raw=b'\x00\xff\x00\x00'; c=lambda t,b:struct.pack('>I',len(b))+t+b+struct.pack('>I',zlib.crc32(t+b))
    return b'\x89PNG\r\n\x1a\n'+c(b'IHDR',struct.pack('>IIBBBBB',1,1,8,2,0,0,0))+c(b'IDAT',zlib.compress(raw))+c(b'IEND',b'')
open(d+'/ok.png','wb').write(png())
open(d+'/fake.png','wb').write(b'<html><script>alert(1)</script></html>'*5)
open(d+'/vid.mp4','wb').write(b'\x00\x00\x00\x18ftypmp42'+b'\x00'*64)
open(d+'/big.png','wb').write(png()+b'\x00'*(11*1024*1024))
P
TOKEN=$(curl -s -X POST $API/admin/auth/login -H 'Content-Type: application/json' -d '{"email":"admin@nutropact.com","password":"Admin@123456"}' | J accessToken)
A="Authorization: Bearer $TOKEN"
up() { curl -s -o /tmp/up.out -w '%{http_code}' -H "$A" -F "file=@$2" $API/admin/uploads/$1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -F file=@$D/ok.png $API/admin/uploads/products)" = 401 ]; check "no token → 401" $?
[ "$(up secrets $D/ok.png)" = 400 ]; check "unknown folder → 400" $?
[ "$(up '..%2Fetc' $D/ok.png)" != 201 ]; check "path-traversal folder rejected" $?
[ "$(curl -s -o /dev/null -w '%{http_code}' -H "$A" $API/admin/uploads/products -X POST)" = 400 ]; check "no file → 400" $?
[ "$(up products $D/fake.png)" = 400 ]; check "HTML disguised as .png → 400 (magic bytes)" $?
[ "$(up blog $D/vid.mp4)" = 400 ]; check "video outside testimonials → 400" $?
[ "$(up products $D/big.png)" = 400 ]; check "image > 10MB → 400" $?
if [ -n "$CLOUDINARY_CLOUD_NAME" ] && [ -n "$CLOUDINARY_API_KEY" ] && [ -n "$CLOUDINARY_API_SECRET" ]; then
  for f in products testimonials blog avatars; do
    c=$(up $f $D/ok.png); u=$(J url < /tmp/up.out)
    [[ "$c" = 201 && "$u" == https://res.cloudinary.com/*/$f/* ]]; check "real upload → $f/ HTTPS URL" $? "$c $(cat /tmp/up.out)"
  done
  c=$(up testimonials $D/vid.mp4); echo "info  video upload status $c (sample file is not a decodable video)"
else
  [ "$(up products $D/ok.png)" = 503 ]; check "valid image, Cloudinary unconfigured → 503 (no disk fallback)" $?
  echo "info  CLOUDINARY_* not set: real-upload checks skipped"
fi
[ -z "$(grep -rlE 'diskStorage|writeFile|createWriteStream' apps/api/src 2>/dev/null)" ] && r=0 || r=1; check "no local-disk write code in apps/api/src" $r
echo "Passed: $PASS  Failed: $FAIL"; [ "$FAIL" = 0 ]
