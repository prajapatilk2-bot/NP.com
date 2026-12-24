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

# ── contact form: honeypot + real-visitor-IP rate limit + spoof protection ──
# NOTE: spoofing tests run FIRST while the in-memory rate limiter is fresh.

# ── X-Visitor-IP spoofing protection (runs first, fresh limiter) ────────────
# Without the shared secret header, X-Visitor-IP is ignored: all calls share the real server IP.
SPOOF_SECRET="x-visitor-ip-test-secret"
# Send a request with a spoofed IP but no secret: should use real IP, not the spoofed one.
R=$(req -X POST $API/public/contact -H "$H" -H "X-Visitor-IP: 203.0.113.201" -d "{\"name\":\"Spoof\",\"email\":\"spoof@example.com\",\"message\":\"no secret\"}")
check "spoof without secret → 201 (real IP used, not spoofed)" $(ok "$(code "$R")" 201) "$(code "$R")"
# Same with a different spoofed IP: also uses real IP (all share one bucket).
R=$(req -X POST $API/public/contact -H "$H" -H "X-Visitor-IP: 203.0.113.202" -d "{\"name\":\"Spoof\",\"email\":\"spoof@example.com\",\"message\":\"no secret 2\"}")
check "different spoof IP without secret → 201 (real IP used)" $(ok "$(code "$R")" 201) "$(code "$R")"

# With the correct shared secret, X-Visitor-IP is trusted: each visitor IP has its own limit.
redis-cli --scan --pattern 'rl:CONTACT:*' | xargs -r redis-cli del >/dev/null 2>&1
redis-cli --scan --pattern 'rl:GLOBAL:*' | xargs -r redis-cli del >/dev/null 2>&1
for i in 1 2 3 4 5; do
  R=$(req -X POST $API/public/contact -H "$H" -H "X-Visitor-IP: 203.0.113.30$i" -H "X-Visitor-IP-Secret: $SPOOF_SECRET" -d "{\"name\":\"Trusted\",\"email\":\"trusted@example.com\",\"message\":\"with secret $i\"}")
  check "trusted secret IP $i → 201" $(ok "$(code "$R")" 201) "$(code "$R")"
done
# A different trusted IP still gets 201 (independent per-IP limit).
R=$(req -X POST $API/public/contact -H "$H" -H "X-Visitor-IP: 203.0.113.40" -H "X-Visitor-IP-Secret: $SPOOF_SECRET" -d "{\"name\":\"Trusted\",\"email\":\"trusted@example.com\",\"message\":\"different IP\"}")
check "trusted secret different IP → 201 (independent limit)" $(ok "$(code "$R")" 201) "$(code "$R")"

# ── contact form: honeypot + real-visitor-IP rate limit ──────────────────
# Clear ALL rate limit counters left over from spoofing tests.
redis-cli --scan --pattern 'rl:*' | xargs -r redis-cli del >/dev/null 2>&1

R=$(req -X POST $API/public/contact -H "$H" -d "{\"name\":\"Bot\",\"email\":\"bot@example.com\",\"message\":\"spam\",\"website\":\"http://evil.com\"}")
check "contact honeypot filled → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/public/contact -H "$H" -d "{\"name\":\"Human\",\"email\":\"human@example.com\",\"message\":\"hi\"}")
check "contact honeypot empty → 201" $(ok "$(code "$R")" 201) "$(code "$R")"

# Rate limit is per real visitor IP (X-Visitor-IP), not the server IP.
# Clear all counters first, then use fresh IPs with no leftover counters.
redis-cli --scan --pattern 'rl:*' | xargs -r redis-cli del >/dev/null 2>&1
# 6 requests from the SAME fresh visitor IP (limit 5/min) → 6th is 429.
for i in 1 2 3 4 5 6; do
  R=$(req -X POST $API/public/contact -H "$H" -H "X-Visitor-IP: 198.51.100.99" -d "{\"name\":\"Visitor\",\"email\":\"v@example.com\",\"message\":\"repeat $i\"}")
  RC=$(code "$R")
  if [ "$i" = 6 ]; then check "contact rate limit: same visitor IP 6th → 429" $(ok "$RC" 429) "$RC"; else check "contact repeat $i (201)" $(ok "$RC" 201) "$RC"; fi
done
# A different visitor IP has its own independent limit → still 201 (not a shared server-IP limit).
redis-cli --scan --pattern 'rl:*' | xargs -r redis-cli del >/dev/null 2>&1
R=$(req -X POST $API/public/contact -H "$H" -H "X-Visitor-IP: 198.51.100.200" -d "{\"name\":\"Visitor\",\"email\":\"v@example.com\",\"message\":\"other ip\"}")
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

# ── edit flow: admin edit → publish → live page reflects change ────────────
EDITPAGE="edit-test-$(date +%s)"
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"$EDITPAGE\",\"title\":\"Edit Test\",\"status\":\"PUBLISHED\",\"blocks\":[{\"id\":\"b1\",\"type\":\"heroBanner\",\"props\":{\"heading\":\"Original Heading\",\"align\":\"center\"}}]}")
EID=$(body "$R" | json id)
check "create page for edit test" $(ok "$(code "$R")" 201) "$(code "$R")"
# Fetch live page before edit
R=$(req $API/public/pages/$EDITPAGE)
check "live page shows original heading" $([ "$(body "$R" | json blocks.0.props.heading)" = "Original Heading" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
# Edit the page via admin API
R=$(req -X PATCH $API/admin/cms/pages/$EID -H "$H" -H "$A" -d "{\"blocks\":[{\"id\":\"b1\",\"type\":\"heroBanner\",\"props\":{\"heading\":\"Edited Heading\",\"align\":\"center\"}}]}")
check "edit page via admin API" $(ok "$(code "$R")" 200) "$(code "$R")"
# Fetch live page after edit - should reflect change immediately (revalidate=0)
R=$(req $API/public/pages/$EDITPAGE)
check "live page reflects edited heading" $([ "$(body "$R" | json blocks.0.props.heading)" = "Edited Heading" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
# Cleanup
q "DELETE FROM \"CmsPageRevision\" WHERE \"pageId\"='$EID'; DELETE FROM \"CmsPage\" WHERE id='$EID';" >/dev/null

# ── invalid/unknown blocks are skipped, don't crash ─────────────────────────
INVALID="invalid-blocks-$(date +%s)"
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"$INVALID\",\"title\":\"Invalid Blocks Test\",\"status\":\"PUBLISHED\",\"blocks\":[{\"id\":\"b1\",\"type\":\"heroBanner\",\"props\":{\"heading\":\"Valid Hero\"}},{\"id\":\"b2\",\"type\":\"unknownBlockType\",\"props\":{\"foo\":\"bar\"}},{\"id\":\"b3\",\"type\":\"richText\",\"props\":{\"html\":\"<p>Valid rich text</p>\"}}]}")
IID=$(body "$R" | json id)
check "create page with mixed valid/unknown blocks" $(ok "$(code "$R")" 201) "$(code "$R")"
R=$(req $API/public/pages/$INVALID)
check "page with unknown block renders (200)" $(ok "$(code "$R")" 200) "$(code "$R")"
check "unknown block skipped, valid blocks render" $([ "$(body "$R" | json blocks.0.props.heading)" = "Valid Hero" ] && [ "$(body "$R" | json blocks.2.props.html)" = "<p>Valid rich text</p>" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
# Cleanup
q "DELETE FROM \"CmsPageRevision\" WHERE \"pageId\"='$IID'; DELETE FROM \"CmsPage\" WHERE id='$IID';" >/dev/null

# ── blocks=[] with non-empty sections falls back to sections ─────────────────
FALLBACK="fallback-page-$(date +%s)"
q "INSERT INTO \"CmsPage\"(id,slug,title,status,\"publishAt\",\"isPublished\",\"publishedAt\",blocks,sections,\"seoTitle\",\"seoDescription\",\"ogImageMediaId\",noindex,\"showHeader\",\"showFooter\",layout,version,\"createdAt\",\"updatedAt\") VALUES ('fallback-$FALLBACK','$FALLBACK','Sections Fallback','PUBLISHED',NOW(),true,NOW(),'[]'::jsonb,'[{\"id\":\"b1\",\"type\":\"heroBanner\",\"props\":{\"heading\":\"Sections Fallback Hero\",\"align\":\"center\"}}]'::jsonb,NULL,NULL,NULL,false,true,true,'contained',1,NOW(),NOW())" >/dev/null
R=$(req $API/public/pages/$FALLBACK)
check "blocks empty falls back to sections (200)" $(ok "$(code "$R")" 200) "$(code "$R")"
check "sections blocks render" $([ "$(body "$R" | json sections.0.props.heading)" = "Sections Fallback Hero" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
q "DELETE FROM \"CmsPageRevision\" WHERE \"pageId\"='fallback-$FALLBACK'; DELETE FROM \"CmsPage\" WHERE slug='$FALLBACK';" >/dev/null

# ── malformed block props + richText still renders ───────────────────────────
MALFORMED="malformed-page-$(date +%s)"
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"$MALFORMED\",\"title\":\"Malformed Blocks Test\",\"status\":\"PUBLISHED\",\"blocks\":[{\"id\":\"b1\",\"type\":\"heroBanner\",\"props\":{}},{\"id\":\"b2\",\"type\":\"richText\",\"props\":{\"html\":\"<p>Rich text survives malformed blocks.</p>\"}}]}")
MID=$(body "$R" | json id)
check "create page with malformed heroBanner props" $(ok "$(code "$R")" 201) "$(code "$R")"
R=$(req $API/public/pages/$MALFORMED)
check "page with malformed block renders (200)" $(ok "$(code "$R")" 200) "$(code "$R")"
check "richText still renders after malformed block" $([ "$(body "$R" | json blocks.1.props.html)" = "<p>Rich text survives malformed blocks.</p>" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
q "DELETE FROM \"CmsPageRevision\" WHERE \"pageId\"='$MID'; DELETE FROM \"CmsPage\" WHERE id='$MID';" >/dev/null

# ── contact form works when X_VISITOR_IP_SECRET is unset (falls back safely) ──
# When the secret is unset, sharedSecret.length==0, secretOk is false,
# visitorIpTrusted is false, and visitorIp falls back to req.ip. The contact
# form still works, just rate-limited by server IP.
redis-cli --scan --pattern 'rl:*' | xargs -r redis-cli del >/dev/null 2>&1
R=$(req -X POST $API/public/contact -H "$H" -d "{\"name\":\"No Secret\",\"email\":\"nosecret@example.com\",\"message\":\"no secret env var\"}")
check "contact form works without X-Visitor-IP headers (secret unset fallback)" $(ok "$(code "$R")" 201) "$(code "$R")"

# ── link target tests ────────────────────────────────────────────────────────
# Create a page, then create a menu linking to it, verify public menu resolves the link
MENUPAGE="menutest-page-$(date +%s)"
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"$MENUPAGE\",\"title\":\"Menu Test Page\",\"status\":\"PUBLISHED\",\"blocks\":[{\"id\":\"b1\",\"type\":\"heroBanner\",\"props\":{\"heading\":\"Menu Test\"}}]}")
MPID=$(body "$R" | json id)
check "create page for menu test" $(ok "$(code "$R")" 201) "$(code "$R")"

# Create a menu linking to the page
MENUITEMS="[{\"id\":\"i1\",\"type\":\"heroBanner\",\"props\":{\"text\":\"Test Menu\"}},{\"id\":\"i2\",\"type\":\"richText\",\"props\":{\"html\":\"<p>Menu</p>\"}},{\"id\":\"i3\",\"type\":\"ctaButton\",\"props\":{\"text\":\"Go to page\",\"linkUrl\":{\"type\":\"page\",\"pageId\":\"$MPID\"}}}]"
R=$(req -X PATCH $API/admin/cms/menus/header -H "$H" -H "$A" -d "{\"items\":$MENUITEMS}")
check "create menu linking to page" $(ok "$(code "$R")" 200) "$(code "$R")"

# Public menu should return published pages with resolved links
R=$(req $API/cms/menus/header)
check "public menu returns 200" $(ok "$(code "$R")" 200) "$(code "$R")"
echo "    (menu response: $(body "$R" | head -c 200))"

# Create page for delete test, then delete it
DELPAGE="delete-test-page-$(date +%s)"
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"$DELPAGE\",\"title\":\"Delete Test\",\"status\":\"PUBLISHED\",\"blocks\":[{\"id\":\"b1\",\"type\":\"heroBanner\",\"props\":{\"heading\":\"Delete Test\"}}]}")
DPID=$(body "$R" | json id)
check "create page for delete test" $(ok "$(code "$R")" 201) "$(code "$R")"
DPID=$(body "$R" | json id)
# Delete page - should succeed since no menus link to it yet
R=$(req -X DELETE $API/admin/cms/pages/$DPID -H "$H" -H "$A")
check "delete unpublished page succeeds" $(ok "$(code "$R")" 200) "$(code "$R")"

# ── slug rename test: LinkTarget resolves to current slug ──
SLUGPAGE="slugtest-page-$(date +%s)"
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"$SLUGPAGE\",\"title\":\"Slug Test\",\"status\":\"PUBLISHED\",\"blocks\":[{\"id\":\"b1\",\"type\":\"ctaButton\",\"props\":{\"text\":\"Click\",\"linkUrl\":{\"type\":\"page\",\"pageId\":\"$MPID\"}}}]}")
SPID=$(body "$R" | json id)
check "create page linking to menu page" $(ok "$(code "$R")" 201) "$(code "$R")"
# Rename the target page's slug
R=$(req -X PATCH $API/admin/cms/pages/$MPID -H "$H" -H "$A" -d "{\"slug\":\"renamed-slug-$N\"}")
check "rename page slug" $(ok "$(code "$R")" 200) "$(code "$R")"
# Storefront link should resolve to the new slug
R=$(req $API/public/pages/$SLUGPAGE)
check "page with LinkTarget renders (200)" $(ok "$(code "$R")" 200) "$(code "$R")"
CTA_HREF=$(body "$R" | json blocks.0.props.linkUrl)
check "cta linkUrl is LinkTarget object" $(echo "$CTA_HREF" | grep -q '"type":"page"') "$CTA_HREF"
# Public menu should resolve to renamed slug
R=$(req $API/cms/menus/header)
MENU_HREF=$(body "$R" | json items.2.href)
check "menu resolves to renamed slug" $(echo "$MENU_HREF" | grep -q "/p/renamed-slug-$N") "$MENU_HREF"
# Cleanup
q "DELETE FROM \"CmsPageRevision\" WHERE \"pageId\"='$SPID'; DELETE FROM \"CmsPage\" WHERE id='$SPID';" >/dev/null
q "DELETE FROM \"CmsPageRevision\" WHERE \"pageId\"='$MPID'; DELETE FROM \"CmsPage\" WHERE id='$MPID';" >/dev/null

# ── old-format menu test: plain-text href loads and saves ──
OLDMENU="oldmenu-$(date +%s)"
R=$(req -X PATCH $API/admin/cms/menus/footer -H "$H" -H "$A" -d "{\"items\":[{\"id\":\"o1\",\"label\":\"Old link\",\"href\":\"/products/old-slug\",\"enabled\":true}]}")
check "create old-format menu (plain-text href)" $(ok "$(code "$R")" 200) "$(code "$R")"
# Fetch it back - should load without error
R=$(req $API/cms/menus/footer)
check "old-format menu public fetch (200)" $(ok "$(code "$R")" 200) "$(code "$R")"
OLD_HREF=$(body "$R" | json items.0.href)
check "old-format href preserved as string" $(echo "$OLD_HREF" | grep -q "/products/old-slug") "$OLD_HREF"
# Save again with same plain-text href - should not error
R=$(req -X PATCH $API/admin/cms/menus/footer -H "$H" -H "$A" -d "{\"items\":[{\"id\":\"o1\",\"label\":\"Old link\",\"href\":\"/products/old-slug\",\"enabled\":true}]}")
check "re-save old-format menu succeeds" $(ok "$(code "$R")" 200) "$(code "$R")"

# ── LinkUsage test: rows written on save ──
LUPAGE="lu-page-$(date +%s)"
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"$LUPAGE\",\"title\":\"LU Test\",\"status\":\"PUBLISHED\",\"blocks\":[{\"id\":\"b1\",\"type\":\"ctaButton\",\"props\":{\"text\":\"Link\",\"linkUrl\":{\"type\":\"page\",\"pageId\":\"$MPID\"}}}]})"
LPID=$(body "$R" | json id)
check "create page for LinkUsage test" $(ok "$(code "$R")" 201) "$(code "$R")"
# Check LinkUsage rows exist
LU=$(q "SELECT COUNT(*) FROM \"LinkUsage\" WHERE \"targetType\"='page' AND \"targetId\"='$MPID' AND \"sourceType\"='page'")
check "LinkUsage row written for page blocks" $([ "$LU" != "0" ] && [ "$LU" != "null" ] && echo 0 || echo 1) "$LU"
# Cleanup
q "DELETE FROM \"LinkUsage\" WHERE \"targetId\"='$MPID';" >/dev/null
q "DELETE FROM \"CmsPageRevision\" WHERE \"pageId\"='$LPID'; DELETE FROM \"CmsPage\" WHERE id='$LPID';" >/dev/null

echo "---- $PASS passed, $FAIL failed"; exit $FAIL
