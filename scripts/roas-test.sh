#!/usr/bin/env bash
# NOTE: clears the integration.* ad-platform credentials it configures (and any already stored) — run it against a test database.
# ROAS / ROI metrics: ad-spend sync (against a mock of the four platform APIs), metric computation, reports, alert rules.
# Requires: API on :3001 started with ROAS_META_BASE_URL / ROAS_GOOGLE_OAUTH_URL / ROAS_GOOGLE_ADS_URL / ROAS_TIKTOK_BASE_URL / ROAS_PINTEREST_BASE_URL
# all = http://127.0.0.1:4597 (scripts/ci-test-all.sh sets them), a seeded DB, psql + python3.
API=${API:-http://localhost:3001/api/v1}
MOCK_PORT=4597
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
near() { python3 -c "import sys;sys.exit(0 if abs(float(sys.argv[1] or 'nan')-float(sys.argv[2]))<=float(sys.argv[3]) else 1)" "$1" "$2" "${3:-0.01}" 2>/dev/null; }
req() { curl -s -w '\n%{http_code}' "$@"; }
body() { sed '$d' <<<"$1"; }
code() { tail -n1 <<<"$1"; }
H='Content-Type: application/json'
TOKEN=$(curl -s -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}' | json accessToken)
A="Authorization: Bearer $TOKEN"
clear_rl() { redis-cli --scan --pattern 'rl:*' 2>/dev/null | xargs -r redis-cli del >/dev/null 2>&1; }
blank_creds() { sql "update \"Settings\" set value='' where key in ($1)" >/dev/null; patch '{"integration.meta_ad_account_id":""}' >/dev/null; }
ALLCREDS="'integration.meta_access_token','integration.meta_ad_account_id','integration.google_ads_customer_id','integration.google_ads_developer_token','integration.google_ads_client_id','integration.google_ads_client_secret','integration.google_ads_refresh_token','integration.tiktok_access_token','integration.tiktok_advertiser_id','integration.pinterest_access_token','integration.pinterest_ad_account_id'"
patch() { clear_rl; req -X PATCH $API/admin/settings -H "$A" -H "$H" -d "$1"; }
sql() { psql "$DATABASE_URL" -tAqc "$1"; }
DAY=2025-03-15
TAG="ROAS-TEST-$$"

# ── mock platform APIs ───────────────────────────────────────────────────────
MOCK=$(mktemp -d)/mock.py
cat > "$MOCK" <<'PY'
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, obj, status=200):
        b = json.dumps(obj).encode(); self.send_response(status); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        p = self.path
        if "/insights" in p: return self.send({"data": [{"campaign_id": "M1", "campaign_name": "Spring Meta", "spend": "1000.00", "impressions": "5000", "clicks": "100", "account_currency": "INR"}]})
        if "/report/integrated/get" in p: return self.send({"code": 0, "data": {"list": [{"dimensions": {"campaign_id": "T1"}, "metrics": {"campaign_name": "Tok One", "spend": "250.50", "impressions": "900", "clicks": "30"}}], "page_info": {"total_page": 1}}})
        if "/reports/tok123" in p: return self.send({"report_status": "FINISHED", "url": "http://127.0.0.1:%d/pin-report" % PORT})
        if p.startswith("/pin-report"): return self.send({"P1": {"CAMPAIGN_ID": "P1", "CAMPAIGN_NAME": "Pin One", "SPEND_IN_MICRO_DOLLAR": 5000000, "IMPRESSION_1": 700, "CLICK_1": 20}})
        self.send({"error": "not found"}, 404)
    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0); self.rfile.read(n)
        p = self.path
        if p.endswith("/token"): return self.send({"access_token": "mock-access"})
        if "googleAds:search" in p: return self.send({"results": [{"campaign": {"id": "G1", "name": "Goog One"}, "metrics": {"costMicros": "500000000", "impressions": "3000", "clicks": "60"}}]})
        if p.endswith("/reports"): return self.send({"token": "tok123"})
        self.send({"error": "not found"}, 404)
PORT = int(sys.argv[1])
HTTPServer(("127.0.0.1", PORT), H).serve_forever()
PY
python3 "$MOCK" $MOCK_PORT & MOCK_PID=$!
sleep 1

# ── fixtures: 5 orders on a fixed past day (each with a known cost / refund) ─
VAR=$(sql "select v.id||'|'||v.\"productId\"||'|'||v.sku||'|'||coalesce(v.\"costPrice\"::text,'') from \"ProductVariant\" v limit 1")
VID=${VAR%%|*}; REST=${VAR#*|}; PID=${REST%%|*}; REST=${REST#*|}; SKU=${REST%%|*}; OLDCOST=${REST#*|}
sql "update \"ProductVariant\" set \"costPrice\"=100 where id='$VID'" >/dev/null
mkorder() { # suffix status payStatus utmSource total shipping qty
  local id="${TAG}-$1" src="NULL"; [ -n "$4" ] && src="'$4'"
  sql "insert into \"Order\"(id,\"orderNumber\",status,\"paymentStatus\",\"fulfillmentStatus\",subtotal,\"discountAmount\",\"shippingAmount\",\"taxAmount\",\"totalAmount\",currency,\"shippingAddress\",\"billingAddress\",metadata,\"paymentMethod\",\"utmSource\",\"createdAt\",\"updatedAt\") values ('$id','$id','$2','$3','UNFULFILLED',$5,0,$6,0,$5,'INR','{}','{}','{}','PREPAID',$src,'$DAY 10:00:00','$DAY 10:00:00')" >/dev/null
  sql "insert into \"OrderItem\"(id,\"orderId\",\"productId\",\"variantId\",sku,name,price,quantity,\"totalAmount\") values ('$id-i','$id','$PID','$VID','$SKU','t',100,$7,100)" >/dev/null
}
cleanup() {
  kill $MOCK_PID 2>/dev/null
  sql "delete from \"Refund\" where \"orderId\" like '$TAG-%'; delete from \"Payment\" where \"orderId\" like '$TAG-%'; delete from \"Order\" where id like '$TAG-%'" >/dev/null
  if [ -z "$OLDCOST" ]; then sql "update \"ProductVariant\" set \"costPrice\"=NULL where id='$VID'" >/dev/null; else sql "update \"ProductVariant\" set \"costPrice\"=$OLDCOST where id='$VID'" >/dev/null; fi
  sql "delete from \"DailyAdSpend\" where date='$DAY'; delete from \"MarketingMetricSnapshot\" where date='$DAY'; delete from \"MetricsAlertRule\" where name like 'ROAS TEST%'" >/dev/null
  blank_creds "$ALLCREDS"
}
trap cleanup EXIT
mkorder a PENDING PAID facebook 3000 100 2     # META revenue 3000, cogs 200, shipping 100 → profit 2700
mkorder b PENDING PAID google 1000 0 1         # GOOGLE revenue 1000, cogs 100, refund 100 → profit 800
mkorder c PENDING PAID "" 500 0 1              # organic: counts in MER only
mkorder d CANCELLED PAID facebook 9999 0 1     # excluded (cancelled)
mkorder e PENDING PENDING facebook 8888 0 1    # excluded (unpaid)
sql "insert into \"Payment\"(id,\"orderId\",provider,amount,currency,status,metadata,\"createdAt\",\"updatedAt\") values ('$TAG-b-p','$TAG-b','MANUAL',100,'INR','CAPTURED','{}',now(),now())" >/dev/null
sql "insert into \"Refund\"(id,\"paymentId\",\"orderId\",amount,status,\"createdAt\") values ('$TAG-b-r','$TAG-b-p','$TAG-b',100,'PROCESSED',now()), ('$TAG-b-r2','$TAG-b-p','$TAG-b',777,'PENDING',now())" >/dev/null

# ── sync with no credentials: graceful skip, nothing thrown ──────────────────
blank_creds "$ALLCREDS"
clear_rl; R=$(req -X POST $API/admin/analytics/roas/sync -H "$A" -H "$H" -d "{\"date\":\"$DAY\"}")
check "R1 sync with no credentials returns 200 and skips every platform" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(all(p.get("status")=="skipped" for p in d["platforms"]) and len(d["platforms"])==4)')" = True ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"

# ── configure the four platforms (mock) and sync ─────────────────────────────
patch '{"integration.meta_access_token":"tok-meta-12345","integration.meta_ad_account_id":"act_111","integration.google_ads_customer_id":"123-456-7890","integration.google_ads_developer_token":"dev-token-12345","integration.google_ads_client_id":"cid","integration.google_ads_client_secret":"secret-12345","integration.google_ads_refresh_token":"refresh-12345","integration.tiktok_access_token":"tok-tt-12345","integration.tiktok_advertiser_id":"999","integration.pinterest_access_token":"tok-pin-12345","integration.pinterest_ad_account_id":"555"}' >/dev/null
clear_rl; R=$(req -X POST $API/admin/analytics/roas/sync -H "$A" -H "$H" -d "{\"date\":\"$DAY\"}")
check "R2 sync pulls spend from all four platforms" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(sorted((p["platform"],p.get("rows")) for p in d["platforms"] if p["ok"]))')" = "[('GOOGLE', 1), ('META', 1), ('PINTEREST', 1), ('TIKTOK', 1)]" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 400)"
check "R3 Pinterest micro-dollars converted USD→INR at the fallback 84 (5 USD = 420)" $(near "$(sql "select spend from \"DailyAdSpend\" where date='$DAY' and platform='PINTEREST'")" 420 0.01 && echo 0 || echo 1) "$(sql "select spend from \"DailyAdSpend\" where date='$DAY' and platform='PINTEREST'")"
check "R4 Google cost_micros / 1e6 stored as INR (500)" $(near "$(sql "select spend from \"DailyAdSpend\" where date='$DAY' and platform='GOOGLE'")" 500 0.01 && echo 0 || echo 1) ""
clear_rl; req -X POST $API/admin/analytics/roas/sync -H "$A" -H "$H" -d "{\"date\":\"$DAY\"}" >/dev/null
check "R5 re-sync is idempotent (still exactly 4 spend rows, 5 metric rows incl. all-platform)" $([ "$(sql "select count(*) from \"DailyAdSpend\" where date='$DAY'")" = 4 ] && [ "$(sql "select count(*) from \"MarketingMetricSnapshot\" where date='$DAY' and \"campaignId\" is null")" = 5 ] && echo 0 || echo 1) "$(sql "select count(*) from \"DailyAdSpend\" where date='$DAY'") / $(sql "select count(*) from \"MarketingMetricSnapshot\" where date='$DAY' and \"campaignId\" is null")"

# ── computed metrics (hand-calculated) ───────────────────────────────────────
snap() { sql "select $2 from \"MarketingMetricSnapshot\" where date='$DAY' and $1"; }
check "M1 META: spend 1000, revenue 3000 (cancelled/unpaid orders excluded)" $(near "$(snap "platform='META' and \"campaignId\" is null" "spend")" 1000 && near "$(snap "platform='META' and \"campaignId\" is null" "revenue")" 3000 && echo 0 || echo 1) ""
check "M2 META gross profit 2700 = 3000 − cogs 200 − shipping 100" $(near "$(snap "platform='META' and \"campaignId\" is null" "\"grossProfit\"")" 2700 && echo 0 || echo 1) ""
check "M3 META ROAS 3.0, ROI 1.7, CPA 1000, ACoS 33.3333, PoAS 2.7" $(near "$(snap "platform='META' and \"campaignId\" is null" "roas")" 3 && near "$(snap "platform='META' and \"campaignId\" is null" "roi")" 1.7 && near "$(snap "platform='META' and \"campaignId\" is null" "cpa")" 1000 && near "$(snap "platform='META' and \"campaignId\" is null" "acos")" 33.3333 0.001 && near "$(snap "platform='META' and \"campaignId\" is null" "poas")" 2.7 && echo 0 || echo 1) ""
check "M4 GOOGLE gross profit 800 (3000-style: 1000 − 100 cogs − refund 100; the PENDING refund is ignored), PoAS 1.6" $(near "$(snap "platform='GOOGLE' and \"campaignId\" is null" "\"grossProfit\"")" 800 && near "$(snap "platform='GOOGLE' and \"campaignId\" is null" "poas")" 1.6 && echo 0 || echo 1) "$(snap "platform='GOOGLE' and \"campaignId\" is null" "\"grossProfit\"")"
check "M5 platform with spend but no orders: ROAS 0, CPA 0 (no division error)" $(near "$(snap "platform='TIKTOK' and \"campaignId\" is null" "roas")" 0 && near "$(snap "platform='TIKTOK' and \"campaignId\" is null" "cpa")" 0 && echo 0 || echo 1) ""
check "M6 all-platform row: spend 2170.50, revenue 4500, MER 2.0732" $(near "$(snap "platform is null" "spend")" 2170.5 && near "$(snap "platform is null" "revenue")" 4500 && near "$(snap "platform is null" "mer")" 2.0732 0.001 && echo 0 || echo 1) "$(snap "platform is null" "spend,revenue,mer")"
check "M7 MER only on the all-platform row; iROAS null without organic session data" $([ -z "$(sql "select 1 from \"MarketingMetricSnapshot\" where date='$DAY' and platform is not null and mer is not null limit 1")" ] && [ -z "$(snap "platform='META' and \"campaignId\" is null" "iroas")" ] && echo 0 || echo 1) ""
check "M8 campaign rows exist for each synced campaign (spend only, no revenue link)" $([ "$(sql "select count(*) from \"MarketingMetricSnapshot\" where date='$DAY' and \"campaignId\" in ('M1','G1','T1','P1')")" = 4 ] && echo 0 || echo 1) ""

# ── report endpoints ─────────────────────────────────────────────────────────
R=$(req "$API/admin/analytics/roas?from=$DAY&to=$DAY&groupBy=day" -H "$A")
check "E1 /roas summary: ROAS = attributed revenue / spend; MER = total revenue / total spend" $([ "$(code "$R")" = 200 ] && near "$(body "$R" | json summary.roas)" 1.8429 0.001 && near "$(body "$R" | json summary.mer)" 2.0732 0.001 && echo 0 || echo 1) "$(code "$R") $(body "$R" | json summary | head -c 300)"
R=$(req "$API/admin/analytics/roas?from=$DAY&to=$DAY&platform=META" -H "$A"); check "E2 /roas?platform=META filters to Meta (ROAS 3.0) but MER stays all-platform" $(near "$(body "$R" | json summary.roas)" 3 && near "$(body "$R" | json summary.mer)" 2.0732 0.001 && echo 0 || echo 1) ""
R=$(req "$API/admin/analytics/roas?from=2025-03-01&to=2025-03-31&groupBy=week" -H "$A"); check "E3 weekly grouping covers the month (gap weeks zero-filled)" $([ "$(body "$R" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)["rows"]))')" -ge 5 ] && echo 0 || echo 1) ""
R=$(req "$API/admin/analytics/roas/spend-breakdown?from=$DAY&to=$DAY" -H "$A"); check "E4 spend-breakdown per platform (Meta 1000, Pinterest 420)" $(near "$(body "$R" | json 0.META)" 1000 && near "$(body "$R" | json 0.PINTEREST)" 420 && near "$(body "$R" | json 0.total)" 2170.5 && echo 0 || echo 1) "$(body "$R" | head -c 300)"
R=$(req "$API/admin/analytics/roas/campaigns?from=$DAY&to=$DAY" -H "$A"); check "E5 campaigns sorted by spend desc, platform names kept" $([ "$(body "$R" | json data.0.name)" = "Spring Meta" ] && [ "$(body "$R" | json total)" = 4 ] && echo 0 || echo 1) "$(body "$R" | head -c 300)"
R=$(req "$API/admin/analytics/roas/campaigns?from=$DAY&to=$DAY&sortBy=name&dir=asc&platform=GOOGLE" -H "$A"); check "E6 campaigns filter + sort" $([ "$(body "$R" | json total)" = 1 ] && [ "$(body "$R" | json data.0.name)" = "Goog One" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
R=$(req "$API/admin/analytics/roas?from=$DAY&to=2025-03-01" -H "$A"); check "E7 from after to → 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req "$API/admin/analytics/roas?from=2020-01-01&to=2026-01-01" -H "$A"); check "E8 range over 366 days → 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req "$API/admin/analytics/roas?from=2025-02-30&to=2025-03-01" -H "$A"); check "E9 impossible date → 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req "$API/admin/analytics/roas?from=$DAY&to=$DAY"); check "E10 requires admin auth" $([ "$(code "$R")" = 401 ] && echo 0 || echo 1) "$(code "$R")"
clear_rl; R=$(req -X POST $API/admin/analytics/roas/sync -H "$A" -H "$H" -d '{"date":"2999-01-01"}'); check "E11 manual sync of a future date → 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"

# ── a platform losing credentials keeps its existing rows ────────────────────
blank_creds "'integration.tiktok_access_token'"
clear_rl; R=$(req -X POST $API/admin/analytics/roas/sync -H "$A" -H "$H" -d "{\"date\":\"$DAY\"}")
check "R6 removing a platform's credentials skips it and keeps its stored spend" $([ "$(sql "select count(*) from \"DailyAdSpend\" where date='$DAY' and platform='TIKTOK'")" = 1 ] && [ "$(body "$R" | python3 -c 'import sys,json;print([p["status"] for p in json.load(sys.stdin)["platforms"] if p["platform"]=="TIKTOK"][0])')" = skipped ] && echo 0 || echo 1) "$(body "$R" | head -c 300)"

# ── alert rules ──────────────────────────────────────────────────────────────
mk() { clear_rl; req -X POST $API/admin/analytics/roas/alerts -H "$A" -H "$H" -d "$1"; }
R=$(mk '{"name":"ROAS TEST bad","metric":"bogus","condition":"BELOW","threshold":2,"channels":["email"],"recipients":["a@b.co"]}'); check "A1 unknown metric → 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(mk '{"name":"ROAS TEST bad","metric":"roas","condition":"BELOW","threshold":2,"channels":["email"],"recipients":["not-an-email"]}'); check "A2 invalid recipient → 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 200)"
R=$(mk '{"name":"ROAS TEST bad","metric":"roas","condition":"BELOW","threshold":2,"channels":["whatsapp"],"recipients":["a@b.co"]}'); check "A3 WhatsApp channel without a phone number → 400" $([ "$(code "$R")" = 400 ] && echo 0 || echo 1) "$(code "$R")"
R=$(mk '{"name":"ROAS TEST low ROAS","metric":"roas","platform":"META","condition":"ABOVE","threshold":2,"windowDays":1,"channels":["email","whatsapp"],"recipients":["Owner@Example.com","+91 98765 43210"],"cooldownHours":6}')
RID=$(body "$R" | json id)
check "A4 create: emails lower-cased, phones stored as digits, defaults applied" $([ "$(code "$R")" = 201 ] && [ "$(body "$R" | json recipients)" = '["owner@example.com", "919876543210"]' ] && [ "$(body "$R" | json isActive)" = True ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
clear_rl; R=$(req -X PATCH $API/admin/analytics/roas/alerts/$RID -H "$A" -H "$H" -d '{"threshold":5}')
check "A5 PATCH one field leaves the rest alone (cooldown 6h, platform META kept)" $([ "$(body "$R" | json cooldownHours)" = 6 ] && [ "$(body "$R" | json platform)" = META ] && near "$(body "$R" | json threshold)" 5 && echo 0 || echo 1) "$(body "$R" | head -c 300)"
clear_rl; R=$(req -X PATCH $API/admin/analytics/roas/alerts/$RID -H "$A" -H "$H" -d '{"platform":null}'); check "A6 platform null clears the platform filter" $([ "$(body "$R" | json platform)" = "" ] && echo 0 || echo 1) "$(body "$R" | head -c 200)"
clear_rl; R=$(req -X PATCH $API/admin/analytics/roas/alerts/$RID -H "$A" -H "$H" -d '{"platform":"META"}' ); 
R=$(req "$API/admin/analytics/roas/alerts" -H "$A"); check "A7 list includes the rule" $(body "$R" | grep -q "$RID" && echo 0 || echo 1) ""
clear_rl; R=$(req -X POST $API/admin/analytics/roas/alerts/$RID/test -H "$A" -H "$H" -d '{}')
check "A8 test endpoint reports per-recipient delivery (SMTP/WhatsApp unconfigured here → ok:false, not a 500) and does not start the cooldown" $([ "$(code "$R")" = 200 ] && [ "$(body "$R" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)["results"]))')" = 2 ] && [ -z "$(sql "select \"lastFiredAt\" from \"MetricsAlertRule\" where id='$RID'")" ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 300)"
clear_rl; R=$(req -X DELETE $API/admin/analytics/roas/alerts/$RID -H "$A"); check "A9 delete" $([ "$(code "$R")" = 200 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req -X DELETE $API/admin/analytics/roas/alerts/$RID -H "$A"); check "A10 deleting again → 404" $([ "$(code "$R")" = 404 ] && echo 0 || echo 1) "$(code "$R")"

echo "---- Passed: $PASS  Failed: $FAIL"; exit $FAIL
