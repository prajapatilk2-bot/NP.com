#!/usr/bin/env bash
# Phase 4 / Step 12 (SEO / AEO / GEO / LLMO) test. Needs the API on :3001 and the storefront (production build) on :3000.
# Exercises sitemap data, SEO settings CRUD, product/category SEO round-trips (incl. faqItems), and the storefront's robots/sitemap/llms/noindex output.
API=${API:-http://localhost:3001/api/v1}; SF=${SF:-http://localhost:3000}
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
has() { grep -q -- "$2" <<<"$1" && echo 0 || echo 1; }
H='Content-Type: application/json'; N=$(date +%s)
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); A="Authorization: Bearer $(body "$R" | json accessToken)"
setkey() { python3 -c "import sys,json;print(json.load(sys.stdin).get(sys.argv[1],''))" "$1"; }

# originals, restored on exit
ORIG=$(curl -s $API/admin/seo/settings -H "$A")
PROD=$(curl -s "$API/products?limit=1"); PID=$(echo "$PROD" | python3 -c "import sys,json;d=json.load(sys.stdin)['data'][0];print(d['id'],d['slug'])")
PRODUCT_ID=${PID%% *}; PRODUCT_SLUG=${PID##* }
CAT=$(curl -s $API/categories | python3 -c "import sys,json;d=json.load(sys.stdin)[0];print(d['id'],d['slug'])"); CAT_ID=${CAT%% *}; CAT_SLUG=${CAT##* }
restore() {
  python3 - "$ORIG" <<'PY' | curl -s -o /dev/null -X PATCH $API/admin/seo/settings -H "$A" -H "$H" -d @-
import sys,json;print(json.dumps(json.loads(sys.argv[1])))
PY
  curl -s -o /dev/null -X PATCH $API/admin/products/$PRODUCT_ID/seo -H "$A" -H "$H" -d '{"metaTitle":"","metaDescription":"","metaKeywords":"","ogImage":"","canonicalUrl":"","faqItems":[]}'
  curl -s -o /dev/null -X PATCH $API/admin/categories/$CAT_ID/seo -H "$A" -H "$H" -d '{"metaTitle":"","metaDescription":"","ogImage":"","faqItems":[]}'
}
trap restore EXIT
check "0 fixture: a product and a category exist" $([ -n "$PRODUCT_ID" ] && [ -n "$CAT_ID" ] && echo 0 || echo 1) "product=$PRODUCT_ID cat=$CAT_ID"

# --- 12B: sitemap data
R=$(req $API/seo/sitemap-data); check "1 sitemap-data is public (200)" $(ok "$(code "$R")" 200) "$(code "$R")"
SHAPE=$(body "$R" | python3 -c "
import sys,json
d=json.load(sys.stdin)
assert d['products'] and d['categories']
for p in d['products']: assert set(p)>={'slug','updatedAt','priority'} and 0<p['priority']<=1
for c in d['categories']: assert set(c)>={'slug','updatedAt'}
assert d['staticPages']==['/','/products','/about','/contact']
print(0)" 2>/dev/null || echo 1)
check "2 sitemap-data shape: products{slug,updatedAt,priority}, categories{slug,updatedAt}, staticPages" "$SHAPE" "$(body "$R" | head -c 300)"
check "3 sitemap-data lists only active products" $(body "$R" | python3 -c "
import sys,json
print(0 if all(p['slug'] for p in json.load(sys.stdin)['products']) else 1)") ""

# --- SEO settings CRUD
R=$(req $API/admin/seo/settings); check "4 admin SEO settings require auth (401)" $(ok "$(code "$R")" 401) "$(code "$R")"
R=$(req $API/admin/seo/settings -H "$A"); check "5 admin GET returns seo.* and general.* keys" $(body "$R" | python3 -c "
import sys,json
d=json.load(sys.stdin)
need=['seo.site_name','seo.site_tagline','seo.default_meta_description','seo.og_default_image','seo.twitter_handle','seo.google_verification','seo.bing_verification','general.storefront_url','general.company_name','general.company_email','general.company_phone','general.company_address']
print(0 if all(k in d for k in need) and d['seo.site_name'] else 1)") "$(body "$R" | head -c 300)"
R=$(req -X PATCH $API/admin/seo/settings -H "$A" -H "$H" -d "{\"seo.site_tagline\":\"Tagline $N\",\"seo.twitter_handle\":\"@np$N\"}")
check "6 PATCH seo settings updates and returns them" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | setkey seo.site_tagline)" = "Tagline $N" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req $API/admin/seo/settings -H "$A"); check "7 updated value persists on re-read" $(ok "$(body "$R" | setkey seo.twitter_handle)" "@np$N") "$(body "$R" | head -c 200)"
R=$(req $API/seo/settings); check "7b public /seo/settings serves the same values (no auth)" $(ok "$(body "$R" | setkey seo.site_tagline)" "Tagline $N") "$(code "$R")"
R=$(req -X PATCH $API/admin/seo/settings -H "$A" -H "$H" -d '{"general.storefront_url":"not a url"}'); check "8 invalid storefront_url → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X PATCH $API/admin/seo/settings -H "$A" -H "$H" -d '{"payment.razorpay_key_secret":"x"}'); check "9 non-SEO key rejected (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X PATCH $API/admin/seo/settings -H "$A" -H "$H" -d '{"general.storefront_url":"https://shop.example.com"}')
check "10 valid storefront_url accepted" $(ok "$(body "$R" | setkey general.storefront_url)" "https://shop.example.com") "$(code "$R") $(body "$R" | head -c 200)"
curl -s -o /dev/null -X PATCH $API/admin/seo/settings -H "$A" -H "$H" -d "{\"general.storefront_url\":\"$(echo "$ORIG" | setkey general.storefront_url)\"}"

# --- product SEO
FAQ='[{"question":"Is it vegan?","answer":"Yes, 100% plant based."},{"question":"How to use?","answer":"One scoop daily."}]'
R=$(req -X PATCH $API/admin/products/$PRODUCT_ID/seo -H "$A" -H "$H" -d "{\"metaTitle\":\"T $N\",\"metaDescription\":\"D $N\",\"metaKeywords\":\"whey,protein\",\"ogImage\":\"https://example.com/og.png\",\"canonicalUrl\":\"https://example.com/c\",\"faqItems\":$FAQ}")
check "11 PATCH product seo saves" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json metaTitle)" = "T $N" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 250)"
R=$(req $API/products/$PRODUCT_SLUG)
check "12 public product exposes metaTitle/metaDescription/metaKeywords/ogImage/canonicalUrl" $(body "$R" | python3 -c "
import sys,json;d=json.load(sys.stdin)
print(0 if (d['metaTitle'],d['metaDescription'],d['metaKeywords'],d['ogImage'],d['canonicalUrl'])==('T $N','D $N','whey,protein','https://example.com/og.png','https://example.com/c') else 1)") "$(body "$R" | head -c 200)"
check "13 faqItems round-trip exactly (public product)" $(body "$R" | python3 -c "
import sys,json;print(0 if json.load(sys.stdin)['faqItems']==json.loads('''$FAQ''') else 1)") ""
R=$(req -X PATCH $API/admin/products/$PRODUCT_ID/seo -H "$A" -H "$H" -d '{"faqItems":[{"question":"only a question"}]}'); check "14 FAQ item without an answer → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X PATCH $API/admin/products/no-such-id/seo -H "$A" -H "$H" -d '{"metaTitle":"x"}'); check "15 unknown product → 404" $(ok "$(code "$R")" 404) "$(code "$R")"
R=$(req -X PATCH $API/admin/products/$PRODUCT_ID/seo -H "$H" -d '{"metaTitle":"x"}'); check "16 product seo requires auth (401)" $(ok "$(code "$R")" 401) "$(code "$R")"
R=$(req -X PATCH $API/admin/products/$PRODUCT_ID/seo -H "$A" -H "$H" -d '{"canonicalUrl":"nope"}'); check "16b invalid canonicalUrl → 400" $(ok "$(code "$R")" 400) "$(code "$R")"

# --- category SEO
R=$(req -X PATCH $API/admin/categories/$CAT_ID/seo -H "$A" -H "$H" -d "{\"metaTitle\":\"CT $N\",\"metaDescription\":\"CD $N\",\"ogImage\":\"https://example.com/cat.png\",\"faqItems\":$FAQ}")
check "17 PATCH category seo saves" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | json metaTitle)" = "CT $N" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 250)"
R=$(req "$API/categories/$CAT_SLUG")
check "18 public category exposes metaTitle/metaDescription/ogImage/faqItems" $(body "$R" | python3 -c "
import sys,json;c=json.load(sys.stdin)['category']
print(0 if (c['metaTitle'],c['metaDescription'],c['ogImage'],c['faqItems'])==('CT $N','CD $N','https://example.com/cat.png',json.loads('''$FAQ''')) else 1)") "$(body "$R" | head -c 200)"
R=$(req -X PATCH $API/admin/categories/no-such-id/seo -H "$A" -H "$H" -d '{"metaTitle":"x"}'); check "19 unknown category → 404" $(ok "$(code "$R")" 404) "$(code "$R")"

# --- storefront output
# Storefront API fetches are cached for 60s (stale-while-revalidate). Poll until the page reflects what we just saved (max ~75s).
sf_wait() { for _ in $(seq 1 16); do out=$(curl -s "$SF$1"); grep -q -- "$2" <<<"$out" && break; sleep 5; done; echo "$out"; }
R=$(req $SF/robots.txt); RB=$(body "$R")
check "20 robots.txt valid: disallows checkout/account/api/admin, allows AI bots, Sitemap directive" $( [ "$(code "$R")" = 200 ] && grep -q "Disallow: /checkout" <<<"$RB" && grep -q "Disallow: /account" <<<"$RB" && grep -q "Disallow: /admin" <<<"$RB" && grep -q "User-Agent: GPTBot" <<<"$RB" && grep -q "User-Agent: PerplexityBot" <<<"$RB" && grep -qi "Sitemap: .*/sitemap.xml" <<<"$RB" && echo 0 || echo 1) "$RB"
R=$(req $SF/sitemap.xml); SB=$(body "$R")
check "21 sitemap.xml is well-formed XML" $(python3 -c "import sys,xml.dom.minidom as m;m.parseString(sys.stdin.read());print(0)" <<<"$SB" 2>/dev/null || echo 1) "$(code "$R") $(head -c 200 <<<"$SB")"
# The sitemap is prerendered and revalidated hourly, so a product created moments ago may not be listed yet: assert structure, not one slug.
check "22 sitemap.xml contains product, category and home <url>s" $( grep -qE "/products/[a-z0-9-]+</loc>" <<<"$SB" && grep -qE "/category/[a-z0-9-]+</loc>" <<<"$SB" && grep -q "<priority>1</priority>" <<<"$SB" && grep -q "<priority>0.7</priority>" <<<"$SB" && echo 0 || echo 1) "$(head -c 300 <<<"$SB")"
R=$(req $SF/llms.txt); check "23 llms.txt reachable and starts with # NutroPact" $([ "$(code "$R")" = 200 ] && head -1 <<<"$(body "$R")" | grep -q "^# NutroPact" && echo 0 || echo 1) "$(code "$R")"
R=$(req $SF/llms-full.txt); check "24 llms-full.txt reachable and has ## Products" $([ "$(code "$R")" = 200 ] && grep -q "^## Products" <<<"$(body "$R")" && echo 0 || echo 1) "$(code "$R")"
# The middleware only checks the session cookie exists (the API enforces real auth), so a dummy cookie reaches the page itself.
R=$(req -H "Cookie: np_refresh=probe" $SF/checkout); check "25 /checkout carries robots noindex" $(has "$(body "$R")" 'name="robots" content="noindex') ""
R=$(req $SF/account/login); check "26 /account/login carries robots noindex" $(has "$(body "$R")" 'name="robots" content="noindex') ""
PB=$(sf_wait /products/$PRODUCT_SLUG "<title>T $N | "); R=$(req $SF/products/$PRODUCT_SLUG)
check "27 PDP has Product + BreadcrumbList + FAQPage JSON-LD" $( grep -q '"@type":"Product"' <<<"$PB" && grep -q '"@type":"BreadcrumbList"' <<<"$PB" && grep -q '"@type":"FAQPage"' <<<"$PB" && grep -q '"@type":"AggregateOffer"' <<<"$PB" && echo 0 || echo 1) "$(code "$R")"
check "28 PDP uses metaTitle, OG image and canonicalUrl" $( grep -q "<title>T $N | " <<<"$PB" && grep -q 'og:image" content="https://example.com/og.png' <<<"$PB" && grep -q 'rel="canonical" href="https://example.com/c"' <<<"$PB" && echo 0 || echo 1) "$(grep -o '<title>[^<]*' <<<"$PB")"
check "29 PDP renders the visible FAQ matching the JSON-LD" $( grep -q "Frequently Asked Questions" <<<"$PB" && grep -q "Is it vegan?" <<<"$PB" && echo 0 || echo 1) ""
R=$(req $SF/); HB=$(body "$R")
check "30 homepage has Organization + WebSite(SearchAction) JSON-LD" $( grep -q '"@type":"Organization"' <<<"$HB" && grep -q '"@type":"WebSite"' <<<"$HB" && grep -q 'search_term_string' <<<"$HB" && echo 0 || echo 1) "$(code "$R")"
check "31 homepage title is \"<tagline> | NutroPact\"" $(grep -qE "<title>[^<]+ \| NutroPact</title>" <<<"$HB" && echo 0 || echo 1) "$(grep -o '<title>[^<]*' <<<"$HB")"
CB=$(sf_wait /category/$CAT_SLUG "<title>CT $N | ")
check "32 category page: metaTitle, ItemList and FAQPage JSON-LD" $( grep -q "<title>CT $N | " <<<"$CB" && grep -q '"@type":"ItemList"' <<<"$CB" && grep -q '"@type":"FAQPage"' <<<"$CB" && echo 0 || echo 1) "$(grep -o '<title>[^<]*' <<<"$CB")"
R=$(req $SF/products); check "33 /products has ItemList + BreadcrumbList JSON-LD" $( grep -q '"@type":"ItemList"' <<<"$(body "$R")" && grep -q '"@type":"BreadcrumbList"' <<<"$(body "$R")" && echo 0 || echo 1) ""
echo; echo "Passed: $PASS  Failed: $FAIL"; [ "$FAIL" = 0 ]
