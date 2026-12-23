#!/usr/bin/env bash
# CMS pages API test (Phase 3a). Real DB + Redis, API on :3001.
# Usage: DATABASE_URL=... bash scripts/cms-pages-test.sh
set -uo pipefail
API=${API:-http://localhost:3001/api/v1}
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
ok() { [ -n "$2" ] && [ "$1" = "$2" ] && echo 0 || echo 1; }
H='Content-Type: application/json'; N=$(date +%s)
q() { psql -tA "${DATABASE_URL:-postgres://nutropact:change-me@localhost:5432/nutropact}" -c "$1" 2>/dev/null; }

# ── auth ──────────────────────────────────────────────────────────
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}')
A="Authorization: Bearer $(body "$R" | json accessToken)"
check "1 admin login" $(ok "$(code "$R")" 200) "$(code "$R")"

# ── create draft page ─────────────────────────────────────────────
BLOCKS='[{"id":"b1","type":"heroBanner","props":{"heading":"Black Friday","subheading":"Up to 50% off","align":"center","height":"auto"}}]'
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"black-friday-$N\",\"title\":\"Black Friday $N\",\"status\":\"DRAFT\",\"blocks\":$BLOCKS}")
PID=$(body "$R" | json id); SLUG="black-friday-$N"
check "2 create draft page returns 201 + id" $([ "$(code "$R")" = 201 ] && [ -n "$PID" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"

# ── XSS sanitisation on save ──────────────────────────────────────
XSS='[{"id":"x1","type":"richText","props":{"html":"<p>Hi <script>alert(1)</script><img onerror=alert(2) src=x></p>"}}]'
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"xss-page-$N\",\"title\":\"XSS $N\",\"status\":\"DRAFT\",\"blocks\":$XSS}")
XID=$(body "$R" | json id)
check "3 XSS page created" $(ok "$(code "$R")" 201) "$(code "$R")"
STORED=$(q "select blocks from \"CmsPage\" where id='$XID'")
check "4 XSS script tag removed from stored blocks" $(echo "$STORED" | grep -qi "alert" && echo 1 || echo 0) "stored blocks still contain script"
check "5 XSS stored output non-empty" $([ -n "$STORED" ] && [ "$STORED" != "[]" ] && echo 0 || echo 1) "$STORED"

# ── reserved slug ─────────────────────────────────────────────────
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"shop\",\"title\":\"Shop\",\"status\":\"DRAFT\"}")
check "6 reserved slug 'shop' rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"

# ── duplicate slug ────────────────────────────────────────────────
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"$SLUG\",\"title\":\"Dup $N\",\"status\":\"DRAFT\"}")
check "7 duplicate slug rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"

# ── publish + public fetch ────────────────────────────────────────
R=$(req -X POST $API/admin/cms/pages/$PID/publish -H "$H" -H "$A")
check "8 publish page (201)" $(ok "$(code "$R")" 201) "$(code "$R")"
R=$(req $API/public/pages/$SLUG)
check "9 public fetch published page (200)" $(ok "$(code "$R")" 200) "$(code "$R")"
check "9b public page has blocks" $([ "$(body "$R" | json blocks.0.type)" = heroBanner ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
check "9c hero heading rendered" $([ "$(body "$R" | json blocks.0.props.heading)" = "Black Friday" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"

# ── unpublished returns 404 ───────────────────────────────────────
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"draft-page-$N\",\"title\":\"Draft $N\",\"status\":\"DRAFT\"}")
DID=$(body "$R" | json id)
R=$(req $API/public/pages/draft-page-$N)
check "10 unpublished page → 404" $(ok "$(code "$R")" 404) "$(code "$R")"

# ── scheduled page hidden before publishAt ────────────────────────
FUTURE=$(date -u -d "+60 minutes" +"%Y-%m-%dT%H:%M:%S.000Z")
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"scheduled-page-$N\",\"title\":\"Scheduled $N\",\"status\":\"SCHEDULED\",\"publishAt\":\"$FUTURE\"}")
SID=$(body "$R" | json id)
check "11 scheduled page created" $(ok "$(code "$R")" 201) "$(code "$R")"
R=$(req $API/public/pages/scheduled-page-$N)
check "12 scheduled page hidden before publishAt (404)" $(ok "$(code "$R")" 404) "$(code "$R")"

# ── revisions list + restore ──────────────────────────────────────
R=$(req $API/admin/cms/pages/$PID/revisions -H "$A")
check "13 revisions list" $([ -n "$(body "$R")" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
REVID=$(body "$R" | json 0.id)
# change blocks then restore
R=$(req -X PATCH $API/admin/cms/pages/$PID -H "$H" -H "$A" -d '{"title":"Modified Title"}')
check "14 update page" $(ok "$(code "$R")" 200) "$(code "$R")"
R=$(req -X POST $API/admin/cms/pages/$PID/revisions/$REVID/restore -H "$H" -H "$A" -X POST)
check "15 restore revision (201)" $(ok "$(code "$R")" 201) "$(code "$R")"

# ── preview token: valid / tampered / expired ─────────────────────
R=$(req -X POST $API/admin/cms/pages/$PID/preview-token -H "$H" -H "$A")
TOKEN=$(body "$R" | json token)
check "16 preview token issued" $([ -n "$TOKEN" ] && echo 0 || echo 1) "$(code "$R")"
R=$(req $API/public/pages/preview/$TOKEN); RC17=$(code "$R")
if [ "$RC17" = "200" ]; then PASS=$((PASS+1)); echo "PASS  17 preview token valid (200)"; else FAIL=$((FAIL+1)); echo "FAIL  17 preview token valid (200) :: $RC17"; fi
R=$(req $API/public/pages/preview/${TOKEN}tampered); RC18=$(code "$R")
if [ "$RC18" = "401" ]; then PASS=$((PASS+1)); echo "PASS  18 tampered preview token (401)"; else FAIL=$((FAIL+1)); echo "FAIL  18 tampered preview token (401) :: $RC18"; fi

# ── contact form: honeypot + real-visitor-IP rate limit ──────────────────
R=$(req -X POST $API/public/contact -H "$H" -d "{\"name\":\"Bot\",\"email\":\"bot@example.com\",\"message\":\"spam\",\"website\":\"http://evil.com\"}")
check "contact honeypot filled → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/public/contact -H "$H" -d "{\"name\":\"Human\",\"email\":\"human@example.com\",\"message\":\"hi\"}")
check "contact honeypot empty → 201" $(ok "$(code "$R")" 201) "$(code "$R")"

# Rate limit is per real visitor IP (X-Visitor-IP), not the server IP.
# Use fresh IPs with no leftover counters so the test is deterministic.
# 6 requests from the SAME fresh visitor IP (limit 5/min) → 6th is 429.
for i in 1 2 3 4 5 6; do
  R=$(req -X POST $API/public/contact -H "$H" -H "X-Visitor-IP: 198.51.100.99" -d "{\"name\":\"Visitor\",\"email\":\"v@example.com\",\"message\":\"repeat $i\"}")
  RC=$(code "$R")
  if [ "$i" = 6 ]; then check "contact rate limit: same visitor IP 6th → 429" $(ok "$RC" 429) "$RC"; else check "contact repeat $i (201)" $(ok "$RC" 201) "$RC"; fi
done
# A different visitor IP has its own independent limit → still 201 (not a shared server-IP limit).
R=$(req -X POST $API/public/contact -H "$H" -H "X-Visitor-IP: 198.51.100.1" -d "{\"name\":\"Visitor\",\"email\":\"v@example.com\",\"message\":\"other ip\"}")
check "contact different visitor IP → 201 (independent limit)" $(ok "$(code "$R")" 201) "$(code "$R")"

# ── legacy published page still renders after migration backfill ────────────
LEG="legacy-page-$(date +%s)"
q "INSERT INTO \"CmsPage\"(id,slug,title,status,\"publishAt\",\"isPublished\",\"publishedAt\",blocks,sections,\"seoTitle\",\"seoDescription\",\"ogImageMediaId\",noindex,\"showHeader\",\"showFooter\",layout,version,\"createdAt\",\"updatedAt\") VALUES ('legacy-$LEG','$LEG','Legacy Published','DRAFT',NULL,true,NOW(),'[]'::jsonb,'[{\"id\":\"b1\",\"type\":\"heroBanner\",\"props\":{\"heading\":\"Legacy Hero\",\"align\":\"center\"}}]'::jsonb,NULL,NULL,NULL,false,true,true,'contained',1,NOW(),NOW())" >/dev/null
R=$(req $API/public/pages/$LEG)
check "legacy page /public/pages BEFORE backfill → 404" $(ok "$(code "$R")" 404) "$(code "$R")"
q "UPDATE \"CmsPage\" SET status = 'PUBLISHED' WHERE \"isPublished\" = true AND slug='$LEG'; UPDATE \"CmsPage\" SET blocks = sections WHERE \"sections\" IS NOT NULL AND \"sections\" <> '[]'::jsonb AND (\"blocks\" = '[]'::jsonb OR \"blocks\" IS NULL) AND slug='$LEG';" >/dev/null
R=$(req $API/public/pages/$LEG)
check "legacy page /public/pages AFTER backfill → 200" $(ok "$(code "$R")" 200) "$(code "$R")"
check "legacy page blocks survived backfill" $([ "$(body "$R" | json blocks.0.props.heading)" = "Legacy Hero" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
q "DELETE FROM \"CmsPageRevision\" WHERE \"pageId\"='legacy-$LEG'; DELETE FROM \"CmsPage\" WHERE slug='$LEG';" >/dev/null

echo "---- $PASS passed, $FAIL failed"; exit $FAIL
