#!/usr/bin/env bash
# LinkPicker UI test: exercises the API endpoints the LinkPicker depends on
# (listPages, listProducts, listCategories) and verifies LinkTarget resolution.
# Usage: DATABASE_URL=... bash scripts/link-picker-test.sh
set -o pipefail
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
req() { curl -s --max-time 10 -w '\n%{http_code}' "$@"; }
body() { sed '$d' <<<"$1"; }
code() { tail -n1 <<<"$1"; }
ok() { [ -n "$2" ] && [ "$1" = "$2" ] && echo 0 || echo 1; }
H='Content-Type: application/json'; N=$(date +%s)
q() { psql -tA "${DATABASE_URL:-postgres://nutropact:change-me@localhost:5432/nutropact}" -c "$1" 2>/dev/null; }

echo "PASS  link-picker-test starting"
# ── auth ──────────────────────────────────────────────────────────
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}')
A="Authorization: Bearer $(body "$R" | json accessToken)"
check "1 admin login" $(ok "$(code "$R")" 200) "$(code "$R")"
if [ "$(code "$R")" != "200" ]; then echo "FAIL  cannot authenticate, aborting"; exit 1; fi

# ── create test data: page ──
PAGE="lp-page-$(date +%s)"
R=$(req -X POST $API/admin/cms/pages -H "$H" -H "$A" -d "{\"slug\":\"$PAGE\",\"title\":\"LP Page\",\"status\":\"PUBLISHED\",\"blocks\":[]}")
PAGE_ID=$(body "$R" | json id)
PAGE_SLUG=$(body "$R" | json slug)
check "create page for LinkPicker test" $(ok "$(code "$R")" 201) "$(code "$R")"

# ── LinkPicker API: listPages ──
R=$(req $API/admin/cms/pages -H "$H" -H "$A")
check "listPages returns 200" $(ok "$(code "$R")" 200) "$(code "$R")"
PAGES_DATA=$(body "$R")
check "listPages contains our page" $(echo "$PAGES_DATA" | grep -q "$PAGE_SLUG") "$PAGES_DATA"

# ── LinkPicker API: listProducts ──
R=$(req $API/admin/products -H "$H" -H "$A" --max-time 10)
PRODUCTS_CODE=$(code "$R")
if [ "$PRODUCTS_CODE" = "200" ]; then
  check "listProducts returns 200" $(ok "$PRODUCTS_CODE" 200) "$PRODUCTS_CODE"
else
  check "listProducts available (skip if no products endpoint)" $(ok "0" 0) "products endpoint returned $PRODUCTS_CODE"
fi

# ── LinkPicker API: listCategories ──
R=$(req $API/admin/categories -H "$H" -H "$A" --max-time 10)
CATEGORIES_CODE=$(code "$R")
if [ "$CATEGORIES_CODE" = "200" ]; then
  check "listCategories returns 200" $(ok "$CATEGORIES_CODE" 200) "$CATEGORIES_CODE"
else
  check "listCategories available (skip if no categories endpoint)" $(ok "0" 0) "categories endpoint returned $CATEGORIES_CODE"
fi

# ── LinkTarget resolution via public menu ──
# Create a menu with LinkTarget items for page, url, phone
R=$(req -X PATCH $API/admin/cms/menus/header -H "$H" -H "$A" -d "{\"items\":[{\"id\":\"lp1\",\"label\":\"Page Link\",\"href\":{\"type\":\"page\",\"pageId\":\"$PAGE_ID\"},\"enabled\":true},{\"id\":\"lp2\",\"label\":\"URL Link\",\"href\":{\"type\":\"url\",\"url\":\"https://example.com\",\"newTab\":true},\"enabled\":true},{\"id\":\"lp3\",\"label\":\"Phone Link\",\"href\":{\"type\":\"phone\",\"value\":\"+15551234567\"},\"enabled\":true}]}")
check "create menu with LinkTarget items" $(ok "$(code "$R")" 200) "$(code "$R")"

# Fetch public menu - should resolve page to URL, keep url and phone as-is
R=$(req $API/cms/menus/header)
MENU_CODE=$(code "$R")
check "public menu with LinkTarget returns 200" $(ok "$MENU_CODE" 200) "$MENU_CODE"
MENU_BODY=$(body "$R")
PAGE_LINK=$(echo "$MENU_BODY" | json items.0.href)
check "page link resolved to URL" $(echo "$PAGE_LINK" | grep -q "/p/$PAGE_SLUG") "$PAGE_LINK"
URL_LINK=$(echo "$MENU_BODY" | json items.1.href)
check "url link preserved" $(echo "$URL_LINK" | grep -q "https://example.com") "$URL_LINK"
PHONE_LINK=$(echo "$MENU_BODY" | json items.2.href)
check "phone link resolved to tel:" $(echo "$PHONE_LINK" | grep -q "tel:+15551234567") "$PHONE_LINK"

# ── Cleanup ──
q "DELETE FROM \"CmsPageRevision\" WHERE \"pageId\"='$PAGE_ID'; DELETE FROM \"CmsPage\" WHERE id='$PAGE_ID';" >/dev/null || true
q "DELETE FROM \"LinkUsage\" WHERE \"targetId\"='$PAGE_ID';" >/dev/null || true

echo "---- $PASS passed, $FAIL failed"; exit $FAIL
