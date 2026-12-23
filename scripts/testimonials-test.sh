#!/usr/bin/env bash
# Testimonials suite: manual CRUD (written/image/video), SSRF, CSV import, Google import (mock Places server), moderation,
# bulk approve, ProductReview sync, homepage endpoint + cache, rotation/expiry, pin/unpin, storefront carousel, admin pages.
# Needs: API on :3001 started with  GOOGLE_PLACES_BASE_URL=http://127.0.0.1:4599 SSRF_DEV_ALLOWLIST=127.0.0.1:4599
#        (non-production only; used for the mock Google server), DATABASE_URL, psql, redis-cli, python3, node (playwright).
#        Storefront (:3000) and admin (:3002) running for the page checks.
API=${API:-http://localhost:3001/api/v1}; SF=${SF:-http://localhost:3000}; AD=${AD:-http://localhost:3002}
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
py() { python3 -c "$1" 2>/dev/null && echo 0 || echo 1; }
q() { psql "$DATABASE_URL" -tAc "$1"; }
flush() { redis-cli del testimonials:homepage testimonials:summary >/dev/null; }
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
H='Content-Type: application/json'; N=$(date +%s); SCR=$(mktemp -d); RIP=$((N%200+20))
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); A="Authorization: Bearer $(body "$R" | json accessToken)"
PID=$(q "select id from \"Product\" where slug='nutropact-whey-protein-gold'"); PNAME=$(q "select name from \"Product\" where id='$PID'")
ORIG_RC=$(q "select \"reviewCount\" from \"Product\" where id='$PID'"); ORIG_AR=$(q "select coalesce(\"averageRating\"::text,'NULL') from \"Product\" where id='$PID'")
for k in homepage_days min_rating_to_feature max_homepage_count; do eval "ORIG_$k=\$(q \"select value from \\\"Settings\\\" where key='testimonial.$k'\")"; done
MOCK_PID=""
cleanup() {
  [ -n "$MOCK_PID" ] && kill $MOCK_PID 2>/dev/null
  q "delete from \"Testimonial\" where \"customerName\" like 'T-TM%' or \"sourceId\" like 'ttm-%' or \"customerName\" like 'Google Tester%' or \"customerName\" in ('Rev T.','Rev')" >/dev/null
  q "delete from \"Testimonial\" where source='GOOGLE' and \"customerName\" like 'Mock %'" >/dev/null
  q "delete from \"ProductReview\" where \"customerId\" in (select id from \"Customer\" where email like 'ttm-%@example.com')" >/dev/null
  q "delete from \"Settings\" where key in ('integration.google_places_api_key','integration.google_place_id')" >/dev/null
  q "update \"Settings\" set value='$ORIG_homepage_days' where key='testimonial.homepage_days'" >/dev/null
  q "update \"Settings\" set value='$ORIG_min_rating_to_feature' where key='testimonial.min_rating_to_feature'" >/dev/null
  q "update \"Product\" set \"reviewCount\"=$ORIG_RC, \"averageRating\"=$([ "$ORIG_AR" = NULL ] && echo NULL || echo "$ORIG_AR") where id='$PID'" >/dev/null
  [ -s "$SCR/featured.ids" ] && while read -r fid; do q "update \"Testimonial\" set \"featuredOnHomepage\"=true where id='$fid'" >/dev/null; done < "$SCR/featured.ids"
  flush; rm -rf "$SCR"
}
trap cleanup EXIT
cleanup_pre() { q "delete from \"Testimonial\" where \"customerName\" like 'T-TM%' or \"customerName\" like 'Mock %'" >/dev/null; }
cleanup_pre
mk() { req -X POST $API/admin/testimonials -H "$A" -H "$H" -d "$1"; }
T() { req -X "$1" $API/admin/testimonials/$2 -H "$A" -H "$H" ${3:+-d "$3"}; }
HP() { curl -s $API/testimonials/homepage; }
INHP() { HP | python3 -c "import sys,json;print('1' if any(t['id']=='$1' for t in json.load(sys.stdin)) else '0')"; }

# ───────── manual entry ─────────
R=$(mk '{"customerName":"T-TM Written","rating":5,"body":"Great stuff <script>alert(1)</script>tastes good","title":"Love it","customerHandle":"@fit_rahul","customerLocation":"Mumbai, India"}'); W1=$(body "$R" | json id)
check "1 POST /admin/testimonials (written) → 201, PENDING, type WRITTEN" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | json status)" = PENDING ] && [ "$(body "$R" | json type)" = WRITTEN ] && [ "$(body "$R" | json source)" = MANUAL ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
check "2 HTML is stripped from the body at write time" $(py "
import json,sys
b='''$(body "$R" | sed "s/'/ /g")'''
d=json.loads(b); assert '<script' not in d['body'] and 'tastes good' in d['body']")  "$(body "$R" | head -c 200)"
R=$(mk '{"customerName":"T-TM Video","rating":5,"type":"VIDEO","videoUrl":"https://www.youtube.com/watch?v=dQw4w9WgXcQ","title":"Review"}'); V1=$(body "$R" | json id)
check "3 manual video with a YouTube URL → 201 + thumbnail auto-derived (hqdefault.jpg)" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | json videoThumbnailUrl)" = "https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 250)"
R=$(mk '{"customerName":"T-TM Short","rating":4,"type":"VIDEO","videoUrl":"https://youtu.be/9bZkp7q19f0"}')
check "4 youtu.be short link → thumbnail derived" $([ "$(body "$R" | json videoThumbnailUrl)" = "https://img.youtube.com/vi/9bZkp7q19f0/hqdefault.jpg" ] && echo 0 || echo 1) "$(body "$R" | head -c 250)"
R=$(mk '{"customerName":"T-TM Direct","rating":4,"type":"VIDEO","videoUrl":"https://cdn.example.com/clip.mp4"}')
check "5 direct video URL → 201, no thumbnail (null), no Vimeo/YouTube call" $([ "$(code "$R")" = 201 ] && [ -z "$(body "$R" | json videoThumbnailUrl)" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 250)"
R=$(mk '{"customerName":"T-TM Image","rating":5,"type":"IMAGE","imageUrls":["https://cdn.example.com/a.jpg","https://cdn.example.com/b.jpg"]}'); I1=$(body "$R" | json id)
check "6 manual image testimonial → 201 with 2 imageUrls" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | python3 -c "import sys,json;print(len(json.load(sys.stdin)['imageUrls']))")" = 2 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(mk '{"customerName":"T-TM Mixed","rating":4,"type":"MIXED","body":"text and pics","imageUrls":["https://cdn.example.com/c.png"]}')
check "7 manual mixed testimonial → 201" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R" | head -c 200)"
R=$(mk '{"customerName":"T-TM Bad","rating":4,"type":"MIXED","body":"no images"}'); check "8 mixed without images → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(mk '{"customerName":"T-TM Bad","rating":4,"type":"WRITTEN"}'); check "9 written without text → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(mk '{"customerName":"T-TM Bad","rating":6,"body":"x"}'); check "10 rating 6 → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(mk '{"rating":5,"body":"x"}'); check "11 missing customerName → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(mk '{"customerName":"T-TM Bad","rating":5,"type":"IMAGE","imageUrls":["http://10.0.0.5/x.jpg"]}'); check "12 SSRF: private IP in imageUrls → 400, not saved" $([ "$(code "$R")" = 400 ] && [ "$(q "select count(*) from \"Testimonial\" where \"customerName\"='T-TM Bad'")" = 0 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(mk '{"customerName":"T-TM Bad","rating":5,"type":"VIDEO","videoUrl":"http://169.254.169.254/latest/meta-data"}'); check "13 SSRF: metadata IP as videoUrl → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(mk '{"customerName":"T-TM Bad","rating":5,"body":"x","customerAvatarUrl":"http://localhost/a.png"}'); check "14 SSRF: localhost avatar URL → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(mk '{"customerName":"T-TM Bad","rating":5,"body":"x","customerAvatarUrl":"javascript:alert(1)"}'); check "15 non-http(s) avatar URL → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/admin/testimonials -H "$H" -d '{"customerName":"T-TM X","rating":5,"body":"x"}'); check "16 create without a token → 401" $(ok "$(code "$R")" 401) "$(code "$R")"
R=$(T PATCH $W1 '{"title":"Edited title","customerLocation":null}'); check "17 PATCH partial update (title set, location cleared)" $([ "$(body "$R" | json title)" = "Edited title" ] && [ -z "$(body "$R" | json customerLocation)" ] && [ "$(body "$R" | json customerName)" = "T-TM Written" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(T GET $W1); check "18 GET /admin/testimonials/:id → 200" $(ok "$(code "$R")" 200) "$(code "$R")"
R=$(req "$API/admin/testimonials?status=PENDING&q=T-TM" -H "$A"); check "19 list filters (status + q) → paginated" $(echo "$(body "$R")" | py "
import sys,json;d=json.load(sys.stdin);assert d['total']>=5 and all(x['status']=='PENDING' for x in d['data']) and 'totalPages' in d") "$(body "$R" | head -c 200)"
R=$(req $API/admin/testimonials/stats -H "$A"); check "20 stats → total/pending/featured/expiringIn24h/google" $(echo "$(body "$R")" | py "
import sys,json;d=json.load(sys.stdin);assert all(k in d for k in ('total','pending','featured','expiringIn24h','google'))") "$(body "$R" | head -c 200)"
R=$(mk '{"customerName":"T-TM Del","rating":5,"body":"to delete"}'); D1=$(body "$R" | json id); R=$(T DELETE $D1); R2=$(T GET $D1)
check "21 DELETE → 200, then GET → 404" $([ "$(code "$R")" = 200 ] && [ "$(code "$R2")" = 404 ] && echo 0 || echo 1) "$(code "$R") $(code "$R2")"

# ───────── CSV ─────────
R=$(req $API/admin/testimonials/csv-template -H "$A"); check "22 GET csv-template → text/csv with the documented header" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | head -1)" = "name,rating,text,date,location,avatar_url,video_url,image_url_1,image_url_2,product_name,handle" ] && echo 0 || echo 1) "$(body "$R" | head -2)"
CT=$(curl -s -D- -o /dev/null $API/admin/testimonials/csv-template -H "$A" | tr -d '\r' | grep -i '^content-type'); check "22b csv-template Content-Type is text/csv" $(echo "$CT" | grep -qi "text/csv" && echo 0 || echo 1) "$CT"
CSV="name,rating,text,date,location,avatar_url,video_url,image_url_1,image_url_2,product_name,handle
T-TM Csv One,5,\"Best creatine, truly\",15/01/2024,Mumbai,,,,,$PNAME,@csv_one
T-TM Csv Two,4,Solid stuff,2024-02-20,Delhi,,https://www.youtube.com/watch?v=aqz-KE-bpKQ,,,,Verified Buyer
T-TM Csv Three,5,,2024-03-01,Pune,,,https://cdn.example.com/s1.jpg,https://cdn.example.com/s2.jpg,,
T-TM Csv Four,3,Text and photo,,,,,https://cdn.example.com/s3.jpg,,,
,5,No name here,,,,,,,,
T-TM Csv Bad Rating,9,Rating out of range,,,,,,,,
T-TM Csv Bad Img,5,Private image,,,,,http://192.168.1.10/x.jpg,,,
T-TM Csv NoContent,5,,,,,,,,,
T-TM Csv Bad Date,5,Bad date,31/02/2024,,,,,,,"
jq1() { python3 -c "import json,sys;print(json.dumps({'csvText':sys.stdin.read()}))"; }
BEFORE=$(q "select count(*) from \"Testimonial\"")
R=$(echo "$CSV" | jq1 | curl -s -w '\n%{http_code}' -X POST $API/admin/testimonials/csv-import/preview -H "$A" -H "$H" -d @-)
check "23 csv-import/preview → valid rows + errors, saves nothing" $([ "$(code "$R")" = 200 ] && [ "$(q "select count(*) from \"Testimonial\"")" = "$BEFORE" ] && [ "$(body "$R" | json preview)" = True ] && [ "$(body "$R" | json valid)" = 4 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(echo "$CSV" | jq1 | curl -s -w '\n%{http_code}' -X POST $API/admin/testimonials/csv-import -H "$A" -H "$H" -d @-)
check "24 csv-import (pasted text) → imported 4, skipped 5, preview false" $([ "$(body "$R" | json imported)" = 4 ] && [ "$(body "$R" | json skipped)" = 5 ] && [ "$(body "$R" | json preview)" = False ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 400)"
check "25 csv errors carry row numbers + reasons (missing name, bad rating, private URL, no content, bad date)" $(echo "$(body "$R")" | py "
import sys,json;d=json.load(sys.stdin);e={x['row']:x['reason'] for x in d['errors']}
assert 'name' in e[6].lower() and 'rating' in e[7].lower() and ('url' in e[8].lower() or 'private' in e[8].lower()) and 'no text' in e[9].lower() and 'date' in e[10].lower(), e") "$(body "$R" | head -c 500)"
check "26 CSV rows are PENDING + source CSV_IMPORT (never auto-published, none featured)" $([ "$(q "select count(*) from \"Testimonial\" where \"customerName\" like 'T-TM Csv%' and status='PENDING' and source='CSV_IMPORT' and not \"featuredOnHomepage\"")" = 4 ] && echo 0 || echo 1)
check "27 CSV type detection: text→WRITTEN, video→VIDEO, images→IMAGE, text+image→MIXED (ordered by name: Four,One,Three,Two)" $([ "$(q "select string_agg(type::text, ',' order by \"customerName\") from \"Testimonial\" where \"customerName\" like 'T-TM Csv%'")" = "MIXED,WRITTEN,IMAGE,VIDEO" ] && echo 0 || echo 1) "$(q "select string_agg(type::text, ',' order by \"customerName\") from \"Testimonial\" where \"customerName\" like 'T-TM Csv%'")"
check "28 CSV: YouTube thumbnail derived, DD/MM/YYYY date parsed, product linked by name, handle kept" $([ "$(q "select \"videoThumbnailUrl\" from \"Testimonial\" where \"customerName\"='T-TM Csv Two'")" = "https://img.youtube.com/vi/aqz-KE-bpKQ/hqdefault.jpg" ] && [ "$(q "select to_char(\"createdAt\" at time zone 'UTC','YYYY-MM-DD') from \"Testimonial\" where \"customerName\"='T-TM Csv One'")" = 2024-01-15 ] && [ "$(q "select \"productId\" from \"Testimonial\" where \"customerName\"='T-TM Csv One'")" = "$PID" ] && [ "$(q "select \"customerHandle\" from \"Testimonial\" where \"customerName\"='T-TM Csv One'")" = "@csv_one" ] && echo 0 || echo 1)
printf 'name,rating,text\nT-TM Csv File,5,Uploaded via multipart\n' > $SCR/up.csv
R=$(req -X POST $API/admin/testimonials/csv-import -H "$A" -F "csv=@$SCR/up.csv;type=text/csv"); check "29 csv-import via multipart file upload → imported 1" $([ "$(body "$R" | json imported)" = 1 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
R=$(req -X POST $API/admin/testimonials/csv-import -H "$A" -H "$H" -d '{"csvText":"foo,bar\n1,2"}'); check "30 CSV without name/rating columns → 400" $(ok "$(code "$R")" 400) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/testimonials/csv-import -H "$A" -H "$H" -d '{}'); check "31 csv-import with no file and no csvText → 400" $(ok "$(code "$R")" 400) "$(code "$R")"

# ───────── Google import ─────────
R=$(req -X POST $API/admin/testimonials/google-import -H "$A"); check "32 google-import with no key/place configured → 400 'not configured'" $([ "$(code "$R")" = 400 ] && echo "$(body "$R")" | grep -qi "not configured" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 250)"
R=$(req -X POST $API/admin/testimonials/google-import/preview -H "$A"); check "33 google-import/preview with nothing configured → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
cat > $SCR/mock.js <<'JS'
const http = require('http'); const fs = require('fs');
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); fs.appendFileSync(process.argv[2], req.url + '\n');
  res.setHeader('content-type', 'application/json');
  if (u.searchParams.get('key') !== 'TESTKEY_abcdef123456') return res.end(JSON.stringify({ status: 'REQUEST_DENIED', error_message: 'The provided API key is invalid. TESTKEY_abcdef123456' }));
  const t = 1700000000;
  res.end(JSON.stringify({ status: 'OK', result: { name: 'NutroPact Store', rating: 4.6, user_ratings_total: 321, reviews: [
    { author_name: 'Mock Asha', author_url: 'https://www.google.com/maps/contrib/1', profile_photo_url: 'https://lh3.googleusercontent.com/a.jpg', rating: 5, text: 'Excellent quality', time: t },
    { author_name: 'Mock Bala', author_url: 'https://www.google.com/maps/contrib/2', rating: 4, text: 'Good value', time: t + 100 },
    { author_name: 'Mock Chen', author_url: 'https://www.google.com/maps/contrib/3', rating: 2, text: 'Slow delivery', time: t + 200 } ] } }));
}).listen(4599, '127.0.0.1');
JS
node $SCR/mock.js $SCR/mock.log & MOCK_PID=$!; sleep 1
R=$(req -X PATCH $API/admin/settings -H "$A" -H "$H" -d '{"integration.google_places_api_key":"TESTKEY_abcdef123456","integration.google_place_id":"ChIJtest123"}')
check "34 saving the Places key: response masks it (never the raw key)" $([ "$(code "$R")" = 200 ] && ! echo "$(body "$R")" | grep -q "TESTKEY_abcdef123456" && body "$R" | py "import sys,json;d=json.load(sys.stdin);assert d['integration.google_places_api_key'].startswith('••••') and d['integration.google_place_id']=='ChIJtest123'" | grep -q "^0"  && echo 0 || echo 1) "$(body "$R" | head -c 200)"
check "35 Places key is encrypted at rest (DB value starts with enc:, no plaintext)" $([ "$(q "select left(value,4) from \"Settings\" where key='integration.google_places_api_key'")" = "enc:" ] && echo 0 || echo 1) "$(q "select left(value,8) from \"Settings\" where key='integration.google_places_api_key'")"
R=$(req -X POST $API/admin/testimonials/google-test -H "$A"); check "36 google-test → place name + rating (no key in response)" $([ "$(body "$R" | json name)" = "NutroPact Store" ] && ! echo "$(body "$R")" | grep -q TESTKEY && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
BEFORE=$(q "select count(*) from \"Testimonial\" where source='GOOGLE'")
R=$(req -X POST $API/admin/testimonials/google-import/preview -H "$A"); check "37 google preview → 3 rows, 2 would import, saves nothing, mentions the 5-review limit" $([ "$(body "$R" | json wouldImport)" = 2 ] && [ "$(q "select count(*) from \"Testimonial\" where source='GOOGLE'")" = "$BEFORE" ] && echo "$(body "$R")" | grep -q "up to 5" && echo 0 || echo 1) "$(body "$R" | head -c 400)"
R=$(req -X POST $API/admin/testimonials/google-import -H "$A"); check "38 google-import → imported 2 (4★+), skipped 1 (2★), note about the 5-review limit" $([ "$(body "$R" | json imported)" = 2 ] && [ "$(body "$R" | json skipped)" = 1 ] && echo "$(body "$R" | json note)" | grep -q "5" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 400)"
check "39 Google rows are PENDING / GOOGLE / handle 'Google Review' with fingerprint + source URL (regardless of rating)" $([ "$(q "select count(*) from \"Testimonial\" where source='GOOGLE' and \"customerName\" like 'Mock %' and status='PENDING' and \"customerHandle\"='Google Review' and length(\"sourceId\")=64 and \"sourceUrl\" like 'https://www.google.com/%' and not \"featuredOnHomepage\"")" = 2 ] && echo 0 || echo 1)
R=$(req -X POST $API/admin/testimonials/google-import -H "$A"); check "40 re-import is deduplicated by SHA-256 fingerprint → imported 0" $([ "$(body "$R" | json imported)" = 0 ] && [ "$(q "select count(*) from \"Testimonial\" where \"customerName\" like 'Mock %'")" = 2 ] && echo 0 || echo 1) "$(body "$R" | head -c 300)"
check "41 Places request used place_id, fields, language and key server-side" $(grep -q "place_id=ChIJtest123" $SCR/mock.log && grep -q "fields=" $SCR/mock.log && grep -q "language=en" $SCR/mock.log && echo 0 || echo 1) "$(tail -1 $SCR/mock.log)"
R=$(req -X PATCH $API/admin/settings -H "$A" -H "$H" -d '{"integration.google_places_api_key":"WRONGKEY_zzzzzzzzzz"}'); R=$(req -X POST $API/admin/testimonials/google-import -H "$A")
check "42 Google API error → 400 with the status, never echoing the key" $([ "$(code "$R")" = 400 ] && echo "$(body "$R")" | grep -q REQUEST_DENIED && ! echo "$(body "$R")" | grep -q "WRONGKEY" && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
curl -s -X PATCH $API/admin/settings -H "$A" -H "$H" -d '{"integration.google_places_api_key":"TESTKEY_abcdef123456"}' >/dev/null

# ───────── moderation + homepage ─────────
flush
R=$(T PATCH $W1/approve); check "43 PATCH :id/approve → APPROVED, featured, expires ≈ +7 days, approvedAt set" $(echo "$(body "$R")" | py "
import sys,json,datetime as D;d=json.load(sys.stdin);assert d['status']=='APPROVED' and d['featuredOnHomepage'] and d['approvedAt']
e=D.datetime.fromisoformat(d['homepageExpiresAt'].replace('Z','+00:00'));n=D.datetime.now(D.timezone.utc);assert 6.9<(e-n).total_seconds()/86400<7.1") "$(body "$R" | head -c 300)"
R=$(mk '{"customerName":"T-TM Low","rating":3,"body":"It was okay"}'); LOW=$(body "$R" | json id); R=$(T PATCH $LOW/approve)
check "44 approving a 3★ testimonial → APPROVED but NOT featured (below min rating)" $([ "$(body "$R" | json status)" = APPROVED ] && [ "$(body "$R" | json featuredOnHomepage)" = False ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
check "45 GET /testimonials/homepage (no auth) → array containing the featured one, not the 3★ nor pending" $([ "$(INHP $W1)" = 1 ] && [ "$(INHP $LOW)" = 0 ] && [ "$(INHP $V1)" = 0 ] && echo 0 || echo 1)
check "46 homepage objects are public-shaped (thumbnail, imageUrls, source; no adminNote/sourceId/status)" $(HP | py "
import sys,json;d=json.load(sys.stdin);t=[x for x in d if x['id']=='$W1'][0]
assert all(k in t for k in ('videoThumbnailUrl','imageUrls','source','rating','customerName')) and not any(k in t for k in ('adminNote','sourceId','status','featuredOnHomepage'))")
check "47 homepage response is cached in Redis (5 min TTL)" $([ "$(redis-cli ttl testimonials:homepage)" -gt 0 ] && [ "$(redis-cli ttl testimonials:homepage)" -le 300 ] && echo 0 || echo 1) "ttl=$(redis-cli ttl testimonials:homepage)"
T PATCH $V1/approve >/dev/null
check "48 approving invalidates the cache (new item visible immediately)" $([ "$(INHP $V1)" = 1 ] && echo 0 || echo 1)
T PATCH $V1/reject >/dev/null; check "49 reject → REJECTED, removed from homepage immediately" $([ "$(INHP $V1)" = 0 ] && [ "$(q "select status::text||\"featuredOnHomepage\"::text from \"Testimonial\" where id='$V1'")" = "REJECTEDfalse" ] && echo 0 || echo 1) "$(q "select status::text||\"featuredOnHomepage\"::text from \"Testimonial\" where id='$V1'")"
R=$(T PATCH $I1/pin); check "50 PATCH :id/pin → featuredOnHomepage true, homepageExpiresAt null" $([ "$(body "$R" | json featuredOnHomepage)" = True ] && [ -z "$(body "$R" | json homepageExpiresAt)" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
T PATCH $I1/approve >/dev/null; check "51 pinned + approved: homepage returns it, and approve does not reset the pin to an expiry" $([ "$(INHP $I1)" = 1 ] && [ -z "$(q "select \"homepageExpiresAt\" from \"Testimonial\" where id='$I1'")" ] && echo 0 || echo 1)
T PATCH $I1/unpin >/dev/null; check "52 unpin → removed from homepage" $([ "$(INHP $I1)" = 0 ] && echo 0 || echo 1)
T PATCH $I1/pin >/dev/null; q "update \"Testimonial\" set \"homepageExpiresAt\"=null where id='$I1'" >/dev/null

# bulk approve
R=$(req -X POST $API/admin/testimonials/bulk-approve -H "$A" -H "$H" -d '{}'); check "53 bulk-approve with neither ids nor minRating → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
PEND5=$(q "select count(*) from \"Testimonial\" where status='PENDING' and rating>=4"); PEND3=$(q "select count(*) from \"Testimonial\" where status='PENDING' and rating<4")
R=$(req -X POST $API/admin/testimonials/bulk-approve -H "$A" -H "$H" -d '{"minRating":4}')
check "54 bulk-approve {minRating:4} → approves exactly all PENDING 4★+" $([ "$(body "$R" | json approved)" = "$PEND5" ] && [ "$PEND5" -gt 0 ] && [ "$(q "select count(*) from \"Testimonial\" where status='PENDING' and rating>=4")" = 0 ] && [ "$(q "select count(*) from \"Testimonial\" where status='PENDING' and rating<4")" = "$PEND3" ] && echo 0 || echo 1) "approved=$(body "$R" | json approved) expected=$PEND5"
check "55 bulk-approved 4★+ are featured with an expiry; Google + CSV ones now on the homepage" $([ "$(q "select count(*) from \"Testimonial\" where \"customerName\" like 'T-TM Csv%' and rating>=4 and \"featuredOnHomepage\" and \"homepageExpiresAt\" is not null")" = 4 ] && echo 0 || echo 1)
R=$(req -X POST $API/admin/testimonials/bulk-approve -H "$A" -H "$H" -d "{\"ids\":[\"$LOW\"]}"); check "56 bulk-approve {ids} works for specific ids" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/testimonials/bulk-reject -H "$A" -H "$H" -d "{\"ids\":[\"$LOW\"]}"); check "57 bulk-reject {ids} → rejected 1" $([ "$(body "$R" | json rejected)" = 1 ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"

# rotation + expiry
T PATCH $W1/approve >/dev/null; flush
q "update \"Testimonial\" set \"homepageExpiresAt\"=now() - interval '1 hour' where id='$W1'" >/dev/null; flush
check "58 an expired testimonial is NOT returned by the homepage endpoint (even before rotation runs)" $([ "$(INHP $W1)" = 0 ] && echo 0 || echo 1)
R=$(req -X POST $API/admin/testimonials/rotate -H "$A"); check "59 expireOldFeatured() (POST /rotate) → expiredCount ≥ 1 and flag cleared" $([ "$(body "$R" | json expiredCount)" -ge 1 ] 2>/dev/null && [ "$(q "select \"featuredOnHomepage\"::text from \"Testimonial\" where id='$W1'")" = false ] && echo 0 || echo 1) "$(body "$R" | head -c 200) / $(q "select \"featuredOnHomepage\" from \"Testimonial\" where id='$W1'")"
check "60 pinned (null expiry) testimonials survive rotation" $([ "$(INHP $I1)" = 1 ] && echo 0 || echo 1)
q "update \"Testimonial\" set \"homepagePriority\"=50 where id='$I1'" >/dev/null; flush
check "61 homepagePriority orders the homepage (highest first)" $([ "$(HP | json 0.id)" = "$I1" ] && echo 0 || echo 1) "$(HP | json 0.id)"
q "update \"Testimonial\" set \"homepagePriority\"=0 where id='$I1'" >/dev/null
curl -s -X PATCH $API/admin/settings -H "$A" -H "$H" -d '{"testimonial.homepage_days":"3"}' >/dev/null
T PATCH $W1/approve >/dev/null; D=$(q "select round(extract(epoch from (\"homepageExpiresAt\" - now()))/86400) from \"Testimonial\" where id='$W1'")
check "62 testimonial.homepage_days setting is honoured (3 days)" $([ "$D" = 3 ] && echo 0 || echo 1) "days=$D"
curl -s -X PATCH $API/admin/settings -H "$A" -H "$H" -d "{\"testimonial.homepage_days\":\"$ORIG_homepage_days\"}" >/dev/null

# ───────── ProductReview → Testimonial sync ─────────
reg() { curl -s -X POST $API/auth/register -H "$H" -H "X-Forwarded-For: 10.7.$RIP.$1" -d "{\"firstName\":\"Rev\",\"lastName\":\"Tester\",\"email\":\"ttm-$1-$N@example.com\",\"phone\":\"98$(printf '%08d' $((70000000+N%1000000+$1)))\",\"password\":\"Test@123456\"}"; }
CA=$(reg 1 | json accessToken); CB=$(reg 2 | json accessToken); CC=$(reg 3 | json accessToken)
rev() { redis-cli --scan --pattern "rl:REVIEW_SUBMIT:*" | xargs -r redis-cli del >/dev/null; curl -s -X POST $API/products/$PID/reviews -H "X-Forwarded-For: 10.9.$((RANDOM%250)).$((RANDOM%250))" -H "$H" -H "Authorization: Bearer $1" -d "$2"; }
RV1=$(rev "$CA" '{"rating":5,"title":"Superb","body":"Mixes perfectly, zero clumps"}' | json id)
RV2=$(rev "$CB" '{"rating":3,"title":"Meh","body":"Average taste"}' | json id)
RV3=$(rev "$CC" '{"rating":4,"title":"Nice","body":"Good for the price"}' | json id)
check "63 fixture: three PENDING reviews created" $([ -n "$RV1" ] && [ -n "$RV2" ] && [ -n "$RV3" ] && echo 0 || echo 1) "$RV1 $RV2 $RV3"
[ "$(q "select count(*) from \"Testimonial\" where \"productReviewId\" in ('$RV1','$RV2','$RV3')")" = 0 ] && S=0 || S=1; check "64 a PENDING review has no testimonial yet" $S
R=$(req -X PATCH $API/admin/reviews/$RV1/approve -H "$A"); check "65 approve a 5★ ProductReview → 200" $(ok "$(code "$R")" 200) "$(code "$R")"
check "66 → Testimonial auto-created: PRODUCT_REVIEW, APPROVED, 'Verified Purchase', name 'Rev T.', product linked" $([ "$(q "select source||'|'||status||'|'||\"customerHandle\"||'|'||\"customerName\"||'|'||\"productId\"||'|'||rating from \"Testimonial\" where \"productReviewId\"='$RV1'")" = "PRODUCT_REVIEW|APPROVED|Verified Purchase|Rev T.|$PID|5" ] && echo 0 || echo 1) "$(q "select source||'|'||status||'|'||\"customerHandle\"||'|'||\"customerName\" from \"Testimonial\" where \"productReviewId\"='$RV1'")"
TV1=$(q "select id from \"Testimonial\" where \"productReviewId\"='$RV1'")
check "67 → it is featured on the homepage (expiry set) and returned by /testimonials/homepage" $([ "$(INHP $TV1)" = 1 ] && [ -n "$(q "select \"homepageExpiresAt\" from \"Testimonial\" where id='$TV1'")" ] && echo 0 || echo 1)
req -X PATCH $API/admin/reviews/$RV2/approve -H "$A" >/dev/null; check "68 approving a 3★ review does NOT create a testimonial (below min rating)" $([ "$(q "select count(*) from \"Testimonial\" where \"productReviewId\"='$RV2'")" = 0 ] && echo 0 || echo 1)
req -X PATCH $API/admin/reviews/$RV1/approve -H "$A" >/dev/null; check "69 re-approving is idempotent (still exactly one testimonial)" $([ "$(q "select count(*) from \"Testimonial\" where \"productReviewId\"='$RV1'")" = 1 ] && echo 0 || echo 1)
req -X PATCH $API/admin/reviews/$RV1/reject -H "$A" >/dev/null; check "70 rejecting the ProductReview → testimonial REJECTED + off the homepage" $([ "$(q "select status::text||\"featuredOnHomepage\"::text from \"Testimonial\" where id='$TV1'")" = "REJECTEDfalse" ] && [ "$(INHP $TV1)" = 0 ] && echo 0 || echo 1)
req -X PATCH $API/admin/reviews/$RV1/approve -H "$A" >/dev/null; check "71 re-approving a rejected review revives the testimonial (APPROVED + featured)" $([ "$(q "select status::text||\"featuredOnHomepage\"::text from \"Testimonial\" where id='$TV1'")" = "APPROVEDtrue" ] && echo 0 || echo 1)
req -X DELETE $API/admin/reviews/$RV1 -H "$A" >/dev/null; check "72 deleting the ProductReview removes its synced testimonial" $([ "$(q "select count(*) from \"Testimonial\" where id='$TV1'")" = 0 ] && echo 0 || echo 1)
q "update \"Testimonial\" set status='REJECTED' where \"productReviewId\"='$RV3'" >/dev/null

# ───────── public list ─────────
R=$(curl -s -w '\n%{http_code}' "$API/testimonials?type=VIDEO"); check "73 GET /testimonials?type=VIDEO → only APPROVED videos, paginated, no auth" $(echo "$(body "$R")" | py "
import sys,json;d=json.load(sys.stdin);assert all(x['type']=='VIDEO' for x in d['data']) and 'totalPages' in d and not any('adminNote' in x or 'status' in x for x in d['data'])") "$(body "$R" | head -c 200)"
R=$(curl -s -w '\n%{http_code}' "$API/testimonials?productId=$PID"); check "74 GET /testimonials?productId= filters by product" $(echo "$(body "$R")" | py "
import sys,json;d=json.load(sys.stdin);assert all(x['product'] and x['product']['id']=='$PID' for x in d['data'])") "$(body "$R" | head -c 200)"
R=$(curl -s -w '\n%{http_code}' "$API/testimonials/summary"); check "75 GET /testimonials/summary → {average,total}" $(echo "$(body "$R")" | py "
import sys,json;d=json.load(sys.stdin);assert 0<=d['average']<=5 and d['total']>=1") "$(body "$R" | head -c 200)"
R=$(curl -s -w '\n%{http_code}' "$API/testimonials?type=BOGUS"); check "76 invalid ?type → 400" $(ok "$(code "$R")" 400) "$(code "$R")"

# ───────── storefront + admin UI ─────────
R=$(mk '{"customerName":"T-TM UI Video","rating":5,"type":"VIDEO","videoUrl":"https://www.youtube.com/watch?v=jNQXAC9IVRw","title":"Watch my result","status":"APPROVED"}'); UIV=$(body "$R" | json id)
q "update \"Testimonial\" set \"homepagePriority\"=100 where id='$UIV'" >/dev/null
q "update \"Testimonial\" set \"homepagePriority\"=99, \"featuredOnHomepage\"=true, status='APPROVED' where id='$I1'" >/dev/null
q "update \"Testimonial\" set \"homepagePriority\"=98 where id='$W1'" >/dev/null
T PATCH $W1/approve >/dev/null; q "update \"Testimonial\" set \"homepagePriority\"=98, source='GOOGLE' where id='$W1'" >/dev/null; flush
check "77 video testimonial created APPROVED in one call is featured immediately" $([ "$(INHP $UIV)" = 1 ] && echo 0 || echo 1)
cat > $SCR/pw.js <<JS
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const out = {};
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const ssr = await (await fetch('$SF/')).text();
  out.ssrHasSection = ssr.includes('What Our Customers Say');
  await p.goto('$SF/', { waitUntil: 'domcontentloaded' });
  try { await p.waitForSelector('[data-testid="testimonials-section"]', { timeout: 20000 }); out.section = true; } catch { out.section = false; }
  if (out.section) {
    out.heading = await p.locator('#testimonials-h').innerText();
    out.avg = await p.locator('[data-testid="testimonials-avg"]').innerText().catch(() => '');
    out.types = await p.locator('[data-testid^="testimonial-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    out.playOverlay = await p.locator('[data-testid="play-overlay"]').count();
    out.thumbSrc = await p.locator('[data-testid="video-thumb"] img').first().getAttribute('src').catch(() => null);
    out.badge = await p.locator('text=Google Review').count() + await p.locator('text=Verified Purchase').count();
    await p.locator('[data-testid="video-thumb"]').first().click();
    try { await p.waitForSelector('iframe', { timeout: 5000 }); } catch {}
    const f = p.locator('iframe').first();
    out.iframeSrc = await f.getAttribute('src').catch(() => null);
    out.iframeAllow = await f.getAttribute('allow').catch(() => null);
    out.iframeSandbox = await f.getAttribute('sandbox').catch(() => null);
    out.iframeFs = await f.evaluate((e) => e.hasAttribute('allowfullscreen')).catch(() => false);
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
    const before = await p.locator('#testimonials-h').evaluate((h) => h.closest('section').querySelector('ul').innerText);
    await p.getByRole('button', { name: 'Next testimonials' }).click();
    await p.waitForTimeout(400);
    const after = await p.locator('#testimonials-h').evaluate((h) => h.closest('section').querySelector('ul').innerText);
    out.advanced = before !== after;
    // order: after the section header, before featured products
    out.order = await p.evaluate(() => { const t = document.querySelector('[data-testid="testimonials-section"]'); const f = document.getElementById('feat-h'); const c = document.getElementById('cats-h'); return { afterCats: !c || !!(c.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING), beforeFeatured: !f || !!(t.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING) }; });
  }
  const m = await b.newPage({ viewport: { width: 390, height: 800 } });
  await m.goto('$SF/', { waitUntil: 'domcontentloaded' });
  try { await m.waitForSelector('[data-testid="testimonials-section"]', { timeout: 20000 }); out.mobileCards = await m.locator('[data-testid^="testimonial-"]').count(); } catch { out.mobileCards = -1; }
  await b.close(); console.log(JSON.stringify(out));
})().catch((e) => { console.log(JSON.stringify({ error: String(e) })); });
JS
PWR=$(cd $SCR && NODE_PATH=$(npm root -g 2>/dev/null):/usr/lib/node_modules timeout 100 node pw.js 2>&1 | tail -1)
echo "  pw: $PWR" | cut -c1-600
check "78 homepage renders the 'What Our Customers Say' section when testimonials are featured (client-side, not in the SSR HTML)" $(echo "$PWR" | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['section'] and d['heading']=='What Our Customers Say' and d['ssrHasSection'] is False") "$PWR"
check "79 header shows '★ avg · N reviews' computed from approved testimonials" $(echo "$PWR" | py "
import sys,json,re;d=json.loads(sys.stdin.read());assert re.match(r'^★ \d\.\d · \d+ reviews?$', d['avg']), d['avg']") "$PWR"
check "80 desktop shows 3 cards at once; written + image + video cards appear in the same carousel" $(echo "$PWR" | py "
import sys,json;d=json.loads(sys.stdin.read());assert len(d['types'])==3 and set(d['types'])=={'testimonial-video','testimonial-image','testimonial-written'}, d['types']") "$PWR"
check "81 video card shows a thumbnail (YouTube hqdefault) with a play overlay" $(echo "$PWR" | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['playOverlay']>=1 and 'img.youtube.com/vi/' in (d['thumbSrc'] or '') and d['thumbSrc'].endswith('hqdefault.jpg'), d['thumbSrc']") "$PWR"
check "82 clicking play opens an iframe embed with the required allow list + allowfullscreen and NO sandbox" $(echo "$PWR" | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['iframeSrc'].startswith('https://www.youtube.com/embed/') and d['iframeAllow']=='accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture' and d['iframeFs'] and d['iframeSandbox'] is None, d") "$PWR"
check "83 next arrow advances the carousel" $(echo "$PWR" | py "
import sys,json;assert json.loads(sys.stdin.read())['advanced']") "$PWR"
check "84 badges render (Verified Purchase / Google Review) for sourced testimonials" $(echo "$PWR" | py "
import sys,json;assert json.loads(sys.stdin.read())['badge']>=1") "$PWR"
check "85 section sits after the categories grid and before featured products" $(echo "$PWR" | py "
import sys,json;o=json.loads(sys.stdin.read())['order'];assert o['afterCats'] and o['beforeFeatured'], o") "$PWR"
check "86 mobile viewport shows 1 card" $(echo "$PWR" | py "
import sys,json;assert json.loads(sys.stdin.read())['mobileCards']==1") "$PWR"

# nothing featured → no section at all
q "select id from \"Testimonial\" where \"featuredOnHomepage\" and \"customerName\" not like 'T-TM%'" > $SCR/featured.ids
q "update \"Testimonial\" set \"featuredOnHomepage\"=false where \"featuredOnHomepage\"" >/dev/null; flush
R=$(curl -s -w '\n%{http_code}' $API/testimonials/homepage); check "87 GET /testimonials/homepage with nothing featured → 200 and []" $([ "$(code "$R")" = 200 ] && [ "$(body "$R")" = "[]" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 100)"
cat > $SCR/pw2.js <<JS
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 900 } }); const out = {};
  const api = []; p.on('response', (r) => { if (r.url().includes('/testimonials/homepage')) api.push(r.status()); });
  await p.goto('$SF/', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => document.getElementById('cats-h') || document.getElementById('feat-h') || document.querySelector('h1'), null, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(3500);
  out.api = api; out.section = await p.locator('[data-testid="testimonials-section"]').count(); out.heading = await p.locator('text=What Our Customers Say').count();
  await b.close(); console.log(JSON.stringify(out));
})().catch((e) => { console.log(JSON.stringify({ error: String(e) })); });
JS
PWR2=$(cd $SCR && NODE_PATH=$(npm root -g 2>/dev/null):/usr/lib/node_modules timeout 90 node pw2.js 2>&1 | tail -1)
check "88 homepage renders NOTHING in the testimonials slot when 0 are featured (no empty container, no heading)" $(echo "$PWR2" | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['section']==0 and d['heading']==0 and 200 in d['api'], d") "$PWR2"

# admin UI
R=$(req $AD/testimonials); check "89 admin /testimonials loads (200, or 307 → /login for the auth gate)" $([ "$(code "$R")" = 200 ] || [ "$(code "$R")" = 307 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req $AD/testimonials/new); check "90 admin /testimonials/new loads" $([ "$(code "$R")" = 200 ] || [ "$(code "$R")" = 307 ] && echo 0 || echo 1) "$(code "$R")"
cat > $SCR/pw3.js <<JS
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1400, height: 1000 } }); const out = {};
  await p.goto('$AD/login', { waitUntil: 'domcontentloaded' });
  await p.fill('input[name=email]', 'admin@nutropact.com'); await p.fill('input[name=password]', 'Admin@123456');
  await p.click('button[type=submit]'); await p.waitForURL(/dashboard/, { timeout: 20000 }).catch(() => {});
  await p.click('a[href="/testimonials"]', { timeout: 10000 }).catch(() => {});
  await p.waitForURL(/\/testimonials$/, { timeout: 10000 }).catch(() => {});
  out.heading = await p.locator('h1').first().innerText().catch(() => '');
  out.stats = await p.locator('dl[aria-label="Testimonial stats"] dt').allInnerTexts().catch(() => []);
  await p.waitForSelector('table tbody tr', { timeout: 15000 }).catch(() => {});
  out.rows = await p.locator('table tbody tr').count();
  out.tabs = await p.locator('[role=tab]').allInnerTexts();
  out.buttons = { google: await p.getByRole('button', { name: 'Google Import' }).count(), csv: await p.getByRole('button', { name: /CSV Import/ }).count(), tpl: await p.getByRole('button', { name: /Download CSV Template/ }).count(), add: await p.getByRole('link', { name: /Add Testimonial/ }).count() };
  await p.getByRole('button', { name: 'Google Import' }).click(); await p.waitForTimeout(500);
  out.googleModal = await p.locator('text=How to find your Place ID').count(); out.googleNote = await p.locator('text=up to 5 most relevant reviews').count();
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.getByRole('button', { name: /CSV Import/ }).click(); await p.waitForTimeout(500);
  out.csvTabs = await p.locator('role=dialog >> [role=tab]').allInnerTexts();
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.getByRole('link', { name: /Add Testimonial/ }).click(); await p.waitForURL(/testimonials\/new/, { timeout: 10000 });
  await p.waitForSelector('text=Preview', { timeout: 10000 });
  await p.getByLabel('Customer name').fill('Preview Person'); await p.getByLabel('Body').fill('Live preview text');
  await p.waitForTimeout(300);
  out.preview = await p.locator('[aria-label="Homepage card preview"]').innerText();
  out.sidebar = await p.locator('aside a[href="/testimonials"]').count();
  await p.goto('$AD/integrations', { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('[data-testid="google-places-card"]', { timeout: 15000 }).catch(() => {});
  out.places = await p.locator('[data-testid="google-places-card"]').count();
  out.placesTest = await p.getByRole('button', { name: 'Test Connection' }).count();
  out.keyType = await p.getByLabel('Places API key').getAttribute('type').catch(() => null);
  await b.close(); console.log(JSON.stringify(out));
})().catch((e) => { console.log(JSON.stringify({ error: String(e) })); });
JS
PWR3=$(cd $SCR && NODE_PATH=$(npm root -g 2>/dev/null):/usr/lib/node_modules timeout 100 node pw3.js 2>&1 | tail -1)
echo "  pw3: $PWR3" | cut -c1-700
check "91 admin list: heading, stats strip (5 tiles), table rows, tabs All/Pending/Approved/Rejected" $(echo "$PWR3" | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['heading']=='Testimonials' and len(d['stats'])==5 and d['rows']>=1 and [t.strip() for t in d['tabs']][:4]==['All','Pending','Approved','Rejected'], d") "$PWR3"
check "92 toolbar: Add Testimonial, Google Import, CSV Import, Download CSV Template" $(echo "$PWR3" | py "
import sys,json;b=json.loads(sys.stdin.read())['buttons'];assert all(v>=1 for v in b.values()), b") "$PWR3"
check "93 Google import modal shows the Place ID guide + the 5-review limit note" $(echo "$PWR3" | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['googleModal']>=1 and d['googleNote']>=1") "$PWR3"
check "94 CSV import modal has Upload file + Paste CSV tabs" $(echo "$PWR3" | py "
import sys,json;t=[x.strip() for x in json.loads(sys.stdin.read())['csvTabs']];assert 'Upload file' in t and 'Paste CSV' in t, t") "$PWR3"
check "95 new-testimonial form shows a live card preview that follows the inputs" $(echo "$PWR3" | py "
import sys,json;p=json.loads(sys.stdin.read())['preview'];assert 'Preview Person' in p and 'Live preview text' in p, p") "$PWR3"
check "96 sidebar has a Testimonials link; Integrations page has the Google Places card (masked/password key field, Test Connection)" $(echo "$PWR3" | py "
import sys,json;d=json.loads(sys.stdin.read());assert d['sidebar']>=1 and d['places']==1 and d['placesTest']>=1 and d['keyType']=='password', d") "$PWR3"
echo "---- Passed: $PASS  Failed: $FAIL"
[ "$FAIL" = 0 ]
