#!/usr/bin/env bash
# Navigation CMS builder API checks. Requires the API on :3001 against a seeded DB. Exit code = number of failed checks.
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
H='Content-Type: application/json'
TOKEN=$(curl -s -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}' | json accessToken)
A="Authorization: Bearer $TOKEN"
patch() { redis-cli --scan --pattern 'rl:SETTINGS_WRITE*' 2>/dev/null | xargs -r redis-cli del >/dev/null 2>&1; req -X PATCH "$API/admin/cms/menus/$1" -H "$A" -H "$H" -d "$2"; }

ORIG=$(curl -s $API/admin/cms/menus -H "$A")
OH=$(python3 -c "import sys,json;print(json.dumps(next((m['items'] for m in json.load(sys.stdin) if m['location']=='header'),[])))" <<<"$ORIG")

# 1 legacy payload (items only) still accepted — old JSON shape unchanged
R=$(patch header '{"items":[{"label":"Shop","href":"/products","sortOrder":0}]}'); check "N1 legacy items-only PATCH ok" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req $API/cms/menus/header); check "N2 public header returns legacy item" $([ "$(body "$R" | json items.0.href)" = /products ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
# 3 enriched round trip
RICH='{"items":[{"label":"Shop","href":"/products","target":"_blank","enabled":true,"badge":"New","badgeColor":"green","icon":"🛍️","sortOrder":0,"children":[{"label":"Protein","href":"/category/protein","enabled":false,"sortOrder":0}]},{"label":"Blog","href":"/blog","enabled":true,"sortOrder":1}],"config":{"announcement":{"enabled":true,"text":"Free shipping","href":"/products","bgColor":"#FF6B00","textColor":"#FFFFFF"},"cta":{"enabled":true,"label":"Shop now","href":"/products","style":"outline"}}}'
R=$(patch header "$RICH"); check "N3 enriched header saved" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req $API/cms/menus/header); B=$(body "$R")
check "N4 badge/icon/target round trip" $([ "$(json items.0.badge <<<"$B")" = New ] && [ "$(json items.0.badgeColor <<<"$B")" = green ] && [ "$(json items.0.target <<<"$B")" = _blank ] && [ "$(json items.0.icon <<<"$B")" = "🛍️" ] && echo 0 || echo 1) "$B"
check "N5 child enabled=false preserved" $([ "$(json items.0.children.0.enabled <<<"$B")" = False ] && echo 0 || echo 1) "$B"
check "N6 announcement + cta config round trip" $([ "$(json config.announcement.text <<<"$B")" = "Free shipping" ] && [ "$(json config.cta.style <<<"$B")" = outline ] && echo 0 || echo 1) "$B"
# 7 items-only PATCH must not wipe config
R=$(patch header '{"items":[{"label":"Shop","href":"/products","sortOrder":0}]}'); R=$(req $API/cms/menus/header)
check "N7 items-only PATCH keeps existing config" $([ "$(body "$R" | json config.announcement.text)" = "Free shipping" ] && echo 0 || echo 1) "$(body "$R" | head -c 300)"
# 8-10 footer / mobile configs
R=$(patch footer '{"items":[{"label":"Help","sortOrder":0,"children":[{"label":"Contact","href":"/contact","enabled":true,"sortOrder":0}]}],"config":{"social":{"instagram":{"enabled":true,"url":"https://instagram.com/x"}},"contact":{"phone":"+91 99999 99999","showPhone":true},"bottom":{"copyright":"© {year} NutroPact","showPayments":true,"payments":["visa","upi"]}}}'); check "N8 footer config saved" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
R=$(req $API/cms/menus/footer); check "N9 footer {year} placeholder + payments stored verbatim" $([ "$(body "$R" | json config.bottom.copyright)" = "© {year} NutroPact" ] && [ "$(body "$R" | json config.bottom.payments.1)" = upi ] && echo 0 || echo 1) "$(body "$R" | head -c 300)"
R=$(patch mobile '{"items":[],"config":{"banner":{"enabled":true,"imageUrl":"https://example.com/b.jpg","href":"/offers","alt":"Offer"},"quickLinks":[{"icon":"🏠","label":"Home","href":"/"}]}}'); check "N10 mobile banner + quick links saved" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
# 11-14 validation
R=$(patch header '{"items":[{"label":"X","href":"javascript:alert(1)"}]}'); check "N11 javascript: href rejected (400)" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(patch header '{"items":[{"label":"X","href":"/ok","children":[{"label":"Y","url":"data:text/html,x"}]}]}'); check "N12 nested data: url rejected (400)" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(patch mobile '{"items":[],"config":{"banner":{"imageUrl":"javascript:x"}}}'); check "N13 config unsafe imageUrl rejected (400)" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(patch header '{"items":"nope"}'); check "N14 non-array items rejected (400)" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req -X PATCH "$API/admin/cms/menus/header" -H "$H" -d '{"items":[]}'); check "N15 unauthenticated PATCH rejected" $([ "$(code "$R")" = 401 ] && echo 0 || echo 1) "$(code "$R")"
# restore
patch header "{\"items\":$OH,\"config\":{}}" >/dev/null; patch footer '{"items":[],"config":{}}' >/dev/null; patch mobile '{"items":[],"config":{}}' >/dev/null
echo "== navigation: $PASS passed, $FAIL failed"; exit $FAIL
