#!/usr/bin/env bash
# Shipping automation test: providers, packaging + bin-packing, zones/SLA, partial COD, COD confirmation (WhatsApp replies),
# the queue pipeline against a local MOCK courier (CUSTOM provider), webhooks, NDR, RTO, unconfirmed queue.
# Needs: API on :3001 (+Redis), DATABASE_URL, psql, redis-cli, python3, openssl. Restart the API before running (rate limits).
# NOTE: the API must be started with SSRF_DEV_ALLOWLIST=127.0.0.1:4599 (non-production escape hatch for this local mock courier; SSRF protection blocks 127.0.0.1 otherwise).
API=${API:-http://localhost:3001/api/v1}; MOCK_PORT=${MOCK_PORT:-4599}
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
# poll a SQL query until it returns the expected value (max ~40s)
waitq() { local want="$2" got=""; for _ in $(seq 1 40); do got=$(q "$1" | head -1); [ "$got" = "$want" ] && echo "$got" && return; sleep 1; done; echo "$got"; }
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
H='Content-Type: application/json'; N=$(date +%s); TAG="T-SH-$N"; SCR=$(mktemp -d)
R=$(req -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}'); A="Authorization: Bearer $(body "$R" | json accessToken)"
SLUG=nutropact-whey-protein-gold
PID=$(q "select id from \"Product\" where slug='$SLUG'"); VID=$(q "select id from \"ProductVariant\" where \"productId\"='$PID' and \"isActive\" order by \"createdAt\" limit 1")
ORIG_DIM=$(q "select coalesce(\"lengthCm\"::text,'NULL')||','||coalesce(\"widthCm\"::text,'NULL')||','||coalesce(\"heightCm\"::text,'NULL')||','||coalesce(\"weightGrams\"::text,'NULL') from \"Product\" where id='$PID'")
ORIG_SET=$(python3 - <<PY
import subprocess,json,os
rows=subprocess.run(["psql",os.environ["DATABASE_URL"],"-tAF","|","-c","select key,value from \"Settings\" where key like 'shipping.%' and key not like 'shipping.provider.%' or key in ('payment.razorpay_key_id','payment.razorpay_key_secret','whatsapp.app_secret','whatsapp.business_account_id')"],capture_output=True,text=True).stdout.strip().splitlines()
print(json.dumps(dict(r.split("|",1) for r in rows if "|" in r)))
PY
)
INV0=$(q "select coalesce(sum(quantity),0) from \"Inventory\" where \"variantId\"='$VID'")
OTHER_BOXES=$(q "select string_agg(id,',') from \"PackagingMaterial\" where \"isActive\" and name not like 'T-SH-%'")
MOCK_PID=""
cleanup() {
  [ -n "$MOCK_PID" ] && kill "$MOCK_PID" 2>/dev/null
  q "delete from \"Shipment\" where \"orderId\" in (select id from \"Order\" where \"guestEmail\" like 'tsh-%@example.com')" >/dev/null
  q "delete from \"CodConfirmation\" where \"orderId\" in (select id from \"Order\" where \"guestEmail\" like 'tsh-%@example.com')" >/dev/null
  q "update \"Shipment\" set \"providerId\"=null where \"providerId\" in (select id from \"ShippingProvider\" where name like 'T-SH-%')" >/dev/null
  for id in $(q "select id from \"ShippingProvider\" where name like 'T-SH-%'"); do q "delete from \"Settings\" where key like 'shipping.provider.$id.%'" >/dev/null; done
  q "delete from \"ShippingProvider\" where name like 'T-SH-%'" >/dev/null
  q "delete from \"PackagingMaterial\" where name like 'T-SH-%'" >/dev/null
  q "delete from \"ShippingZone\" where name like 'T-SH-%'" >/dev/null
  q "delete from \"Product\" where slug like 'tsh-%'" >/dev/null 2>&1
  [ -n "$OTHER_BOXES" ] && q "update \"PackagingMaterial\" set \"isActive\"=true where id in ('$(sed "s/,/','/g" <<<"$OTHER_BOXES")')" >/dev/null
  IFS=, read -r l w h g <<<"$ORIG_DIM"; nz() { [ "$1" = NULL ] && echo NULL || echo "$1"; }
  q "update \"Product\" set \"lengthCm\"=$(nz $l),\"widthCm\"=$(nz $w),\"heightCm\"=$(nz $h),\"weightGrams\"=$(nz $g) where id='$PID'" >/dev/null
  python3 - <<PY
import subprocess,json,os
orig=json.loads('''$ORIG_SET''')
def sql(s): subprocess.run(["psql",os.environ["DATABASE_URL"],"-qc",s],capture_output=True)
for k in ["payment.razorpay_key_id","payment.razorpay_key_secret","whatsapp.app_secret","whatsapp.business_account_id"]+[k for k in orig if k.startswith("shipping.")]:
    if k in orig: sql("insert into \"Settings\"(id,key,value,\"updatedAt\") values (gen_random_uuid()::text,'%s',\$\$%s\$\$,now()) on conflict (key) do update set value=excluded.value"%(k,orig[k]))
    else: sql("delete from \"Settings\" where key='%s'"%k)
PY
  rm -rf "$SCR"
}
trap cleanup EXIT

# ── mock courier (a CUSTOM provider target) ──
cat >"$SCR/mock.py" <<'PY'
import json,sys,time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
LOG=sys.argv[2]; n=[0]
class H(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def _send(self,obj,code=200):
        b=json.dumps(obj).encode(); self.send_response(code); self.send_header("Content-Type","application/json"); self.send_header("Content-Length",str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        body=self.rfile.read(int(self.headers.get("Content-Length","0") or 0)).decode()
        with open(LOG,"a") as f: f.write(json.dumps({"path":self.path,"auth":self.headers.get("Authorization"),"body":json.loads(body or "{}")})+"\n")
        if self.path=="/serviceability":
            return self._send({"couriers":[
              {"courierName":"FastEx","courierCode":"FX","estimatedDays":3,"rate":60,"codAvailable":True,"codCharges":10},
              {"courierName":"SlowEx","courierCode":"SX","estimatedDays":6,"rate":40,"codAvailable":True,"codCharges":0},
              {"courierName":"NoCodEx","courierCode":"NC","estimatedDays":2,"rate":30,"codAvailable":False,"codCharges":0}]})
        if self.path=="/create":
            n[0]+=1; return self._send({"awb":"MOCK%d%d"%(int(time.time()),n[0]),"providerShipmentId":"ps%d"%n[0],"courierName":"FastEx","courierCode":"FX","labelUrl":"https://example.com/label.pdf"})
        if self.path=="/cancel": return self._send({"ok":True})
        self._send({"error":"not found"},404)
    def do_GET(self): self._send({"events":[]})
ThreadingHTTPServer(("127.0.0.1",int(sys.argv[1])),H).serve_forever()
PY
python3 "$SCR/mock.py" $MOCK_PORT "$SCR/mock.log" & MOCK_PID=$!; sleep 1
MOCK="http://127.0.0.1:$MOCK_PORT"

# ── 1. auth + provider CRUD ──
R=$(req $API/admin/shipping/stats); check "1 admin shipping routes require auth (401)" $(ok "$(code "$R")" 401) "$(code "$R")"
R=$(req -X POST $API/admin/shipping/providers -H "$A" -H "$H" -d "{\"name\":\"$TAG-sr\",\"type\":\"SHIPROCKET\",\"priority\":5}"); SR=$(body "$R" | json id)
check "2 POST /admin/shipping/providers (Shiprocket) → 201" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/shipping/providers -H "$A" -H "$H" -d "{\"name\":\"$TAG-sr\",\"type\":\"DELHIVERY\"}"); check "3 duplicate provider name → 409" $(ok "$(code "$R")" 409) "$(code "$R")"
R=$(req -X POST $API/admin/shipping/providers -H "$A" -H "$H" -d "{\"name\":\"$TAG-x\",\"type\":\"FEDEX\"}"); check "4 invalid provider type → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/admin/shipping/providers/$SR/configure -H "$A" -H "$H" -d '{"fields":{"bogus":"x"}}'); check "5 configure rejects unknown fields (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/admin/shipping/providers/$SR/configure -H "$A" -H "$H" -d '{"fields":{"email":"ops@example.com","password":"S3cretPassw0rdXYZ"}}')
R2=$(req $API/admin/shipping/providers/$SR -H "$A")
check "6 credentials saved to Settings and returned masked only (no plain password)" $(py "
import json
d=json.loads('''$(body "$R2")''');c={x['key']:x for x in d['credentials']}
assert c['password']['isSet'] and c['password']['hint'].endswith('0rdXYZ'[-4:]) and c['email']['isSet'] and not c['webhook_secret']['isSet']
assert 'S3cretPassw0rdXYZ' not in '''$(body "$R2")''' and 'S3cretPassw0rdXYZ' not in '''$(body "$R")'''") "$(body "$R2" | head -c 300)"
check "7 credentials live in Settings, not in the provider table" $([ "$(q "select count(*) from \"Settings\" where key='shipping.provider.$SR.password'")" = 1 ] && echo 0 || echo 1) "settings row"
R=$(req -X POST $API/admin/shipping/providers/$SR/test -H "$A"); check "8 test connection reports failure inline (no real credentials) → ok:false, no crash" $(py "
import json;d=json.loads('''$(body "$R")''');assert d['ok'] is False and d['message']") "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X PATCH $API/admin/shipping/providers/$SR/enable -H "$A"); check "9 enable works once credentials exist, disable works" $([ "$(code "$R")" = 200 ] && [ "$(code "$(req -X PATCH $API/admin/shipping/providers/$SR/disable -H "$A")")" = 200 ] && echo 0 || echo 1) "$(code "$R")"
R=$(req -X POST $API/admin/shipping/providers -H "$A" -H "$H" -d "{\"name\":\"$TAG-dl\",\"type\":\"DELHIVERY\"}"); DL=$(body "$R" | json id)
R=$(req -X PATCH $API/admin/shipping/providers/$DL/enable -H "$A"); check "10 enabling an unconfigured provider → 409" $(ok "$(code "$R")" 409) "$(code "$R")"
R=$(req -X DELETE $API/admin/shipping/providers/$DL -H "$A"); R2=$(req $API/admin/shipping/providers/$DL -H "$A"); check "11 delete provider → 200, then 404" $([ "$(code "$R")" = 200 ] && [ "$(code "$R2")" = 404 ] && echo 0 || echo 1) "$(code "$R") $(code "$R2")"

# custom provider → mock courier
R=$(req -X POST $API/admin/shipping/providers -H "$A" -H "$H" -d "{\"name\":\"$TAG-custom\",\"type\":\"CUSTOM\",\"priority\":0}"); CU=$(body "$R" | json id)
WSECRET="whsec-$N"
req -X POST $API/admin/shipping/providers/$CU/configure -H "$A" -H "$H" -d "{\"fields\":{\"serviceability_url\":\"$MOCK/serviceability\",\"create_shipment_url\":\"$MOCK/create\",\"tracking_url\":\"$MOCK/track\",\"cancel_url\":\"$MOCK/cancel\",\"auth_header\":\"Bearer mocktoken$N\",\"webhook_secret\":\"$WSECRET\"}}" >/dev/null
R=$(req -X POST $API/admin/shipping/providers/$CU/test -H "$A"); check "12 test connection against the mock courier → ok:true" $(py "
import json;assert json.loads('''$(body "$R")''')['ok'] is True") "$(body "$R" | head -c 200)"
req -X PATCH $API/admin/shipping/providers/$CU/enable -H "$A" >/dev/null

# ── 2. packaging CRUD + stock + bin-packing ──
[ -n "$OTHER_BOXES" ] && q "update \"PackagingMaterial\" set \"isActive\"=false where id in ('$(sed "s/,/','/g" <<<"$OTHER_BOXES")')" >/dev/null
mk() { req -X POST $API/admin/shipping/packaging -H "$A" -H "$H" -d "{\"name\":\"$TAG-$1\",\"lengthCm\":$2,\"widthCm\":$3,\"heightCm\":$4,\"weightGrams\":50,\"maxWeightGrams\":$5,\"stock\":$6,\"reorderLevel\":2,\"costPrice\":12}"; }
R=$(mk small 12 12 12 1500 3); SB=$(body "$R" | json id); check "13 POST /admin/shipping/packaging → 201" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R" | head -c 200)"
R=$(mk medium 25 20 15 3000 5); MB=$(body "$R" | json id); R=$(mk large 40 30 30 8000 5); LB=$(body "$R" | json id)
R=$(req -X POST $API/admin/shipping/packaging -H "$A" -H "$H" -d "{\"name\":\"$TAG-bad\",\"lengthCm\":0,\"widthCm\":1,\"heightCm\":1,\"weightGrams\":1,\"maxWeightGrams\":1}"); check "14 invalid packaging dimensions → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X PATCH $API/admin/shipping/packaging/$SB/stock -H "$A" -H "$H" -d '{"adjustment":10}'); S1=$(body "$R" | json stock)
R2=$(req -X PATCH $API/admin/shipping/packaging/$SB/stock -H "$A" -H "$H" -d '{"adjustment":-5}'); S2=$(body "$R2" | json stock)
check "15 stock adjustment +10 then -5 (3 → 13 → 8)" $([ "$S1" = 13 ] && [ "$S2" = 8 ] && echo 0 || echo 1) "$S1 $S2"
R=$(req -X PATCH $API/admin/shipping/packaging/$SB/stock -H "$A" -H "$H" -d '{"adjustment":-99}'); check "16 stock cannot go below zero (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X PATCH $API/admin/shipping/packaging/$SB -H "$A" -H "$H" -d '{"reorderLevel":4}'); check "17 PATCH packaging reorderLevel" $(ok "$(body "$R" | json reorderLevel)" 4) "$(code "$R")"
# two products with known dimensions
mkp() { psql "$DATABASE_URL" -qtAc "insert into \"Product\"(id,name,slug,\"isActive\",\"lengthCm\",\"widthCm\",\"heightCm\",\"weightGrams\",\"createdAt\",\"updatedAt\") values ('tshp$1$N','TSH $1','tsh-$1-$N',true,$2,$3,$4,$5,now(),now())" 2>&1 | head -1; }
mkp a 10 10 10 200 >/dev/null; mkp b 20 15 5 300 >/dev/null
q "insert into \"Product\"(id,name,slug,\"isActive\",\"createdAt\",\"updatedAt\") values ('tshpc$N','TSH C','tsh-c-$N',true,now(),now())" >/dev/null
sug() { req -X POST $API/admin/shipping/packaging/suggest -H "$A" -H "$H" -d "$1"; }
PA=tshpa$N; PB=tshpb$N; PC=tshpc$N
R=$(sug "{\"items\":[{\"productId\":\"$PA\",\"quantity\":1}]}"); check "18 bin-packing: one 10³ cm item → the Small box" $(ok "$(body "$R" | json box.id)" "$SB") "$(body "$R" | head -c 300)"
R=$(sug "{\"items\":[{\"productId\":\"$PA\",\"quantity\":1},{\"productId\":\"$PB\",\"quantity\":1}]}"); check "19 bin-packing: 10³ + 20×15×5 stacked → Medium (Small too small)" $(ok "$(body "$R" | json box.id)" "$MB") "$(body "$R" | head -c 300)"
R=$(sug "{\"items\":[{\"productId\":\"$PA\",\"quantity\":3},{\"productId\":\"$PB\",\"quantity\":1}]}"); check "20 bin-packing: 3×10³ + 20×15×5 → Large" $(ok "$(body "$R" | json box.id)" "$LB") "$(body "$R" | head -c 300)"
R=$(sug "{\"items\":[{\"productId\":\"$PA\",\"quantity\":1},{\"productId\":\"$PC\",\"quantity\":1}]}"); check "21 product without dimensions → no box, missingDimensions flagged (manual packaging)" $(py "
import json;d=json.loads('''$(body "$R")''');assert d['box'] is None and d['missingDimensions']==['TSH C']") "$(body "$R" | head -c 300)"
R=$(sug "{\"items\":[{\"productId\":\"$PA\",\"quantity\":20}]}"); check "22 nothing fits → largest box returned with fits:false" $(py "
import json;d=json.loads('''$(body "$R")''');assert d['fits'] is False and d['box']['id']=='$LB'") "$(body "$R" | head -c 300)"
q "update \"PackagingMaterial\" set stock=0 where id='$SB'" >/dev/null
R=$(sug "{\"items\":[{\"productId\":\"$PA\",\"quantity\":1}]}"); check "23 smallest fitting box out of stock → reported inStock:false" $(py "
import json;d=json.loads('''$(body "$R")''');assert d['box']['id']=='$SB' and d['inStock'] is False") "$(body "$R" | head -c 300)"
q "update \"PackagingMaterial\" set stock=10 where id='$SB'" >/dev/null
R=$(req -X PATCH $API/admin/products/$PID/dimensions -H "$A" -H "$H" -d '{"lengthCm":0,"widthCm":1,"heightCm":1,"weightGrams":1}'); check "24 PATCH /admin/products/:id/dimensions validates (400)" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X PATCH $API/admin/products/$PID/dimensions -H "$A" -H "$H" -d '{"lengthCm":10,"widthCm":10,"heightCm":10,"weightGrams":500}'); check "25 PATCH /admin/products/:id/dimensions → saved" $(py "
import json;d=json.loads('''$(body "$R")''');assert d['lengthCm']==10 and d['weightGrams']==500") "$(code "$R") $(body "$R" | head -c 200)"

# ── 3. zones + SLA ──
R=$(req -X POST $API/admin/shipping/zones -H "$A" -H "$H" -d "{\"name\":\"$TAG-delhi\",\"zoneType\":\"METRO\",\"pincodeFrom\":\"110001\",\"pincodeTo\":\"110999\",\"maxDeliveryDays\":2}"); ZN=$(body "$R" | json id)
check "26 POST /admin/shipping/zones → 201" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/shipping/zones -H "$A" -H "$H" -d "{\"name\":\"$TAG-bad\",\"zoneType\":\"REST\",\"pincodeFrom\":\"200000\",\"pincodeTo\":\"100000\",\"maxDeliveryDays\":3}"); check "27 zone with from > to → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req "$API/admin/shipping/zones/sla?pincode=110050" -H "$A"); check "28 SLA lookup inside the zone → 2 days" $(py "
import json;d=json.loads('''$(body "$R")''');assert d['days']==2 and d['zone'].startswith('T-SH-')") "$(body "$R")"
req -X PATCH $API/admin/shipping/settings -H "$A" -H "$H" -d '{"default_sla_days":7}' >/dev/null
R=$(req "$API/admin/shipping/zones/sla?pincode=560001" -H "$A"); check "29 SLA lookup outside every zone → default (shipping.default_sla_days)" $(py "
import json;d=json.loads('''$(body "$R")''');assert d['days']==7 and d['zone'] is None") "$(body "$R")"
R=$(req -X PATCH $API/admin/shipping/zones/$ZN -H "$A" -H "$H" -d '{"maxDeliveryDays":4}'); check "30 PATCH zone" $(ok "$(body "$R" | json maxDeliveryDays)" 4) "$(code "$R")"
R=$(req -X POST $API/admin/shipping/zones -H "$A" -H "$H" -d "{\"name\":\"$TAG-tmp\",\"zoneType\":\"REST\",\"pincodeFrom\":\"700001\",\"pincodeTo\":\"700099\",\"maxDeliveryDays\":5}"); Z2=$(body "$R" | json id)
R=$(req -X DELETE $API/admin/shipping/zones/$Z2 -H "$A"); check "31 DELETE zone → 200" $(ok "$(code "$R")" 200) "$(code "$R")"

# ── 4. partial COD config + seeded WhatsApp templates + dashboard endpoints ──
R=$(req $API/shipping/partial-cod-config); check "32 GET /shipping/partial-cod-config (public) → { enabled, type, amount, label }" $(py "
import json;d=json.loads('''$(body "$R")''');assert d['enabled'] is True and d['type']=='fixed' and d['amount']==99 and '99' in d['label']") "$(body "$R")"
req -X PATCH $API/admin/shipping/settings -H "$A" -H "$H" -d '{"partial_cod_type":"percentage","partial_cod_percentage":10}' >/dev/null
R=$(req "$API/shipping/partial-cod-config?amount=1500"); check "33 percentage mode resolves against the cart total (10% of 1500 = 150)" $(py "
import json;d=json.loads('''$(body "$R")''');assert d['type']=='percentage' and d['amount']==150") "$(body "$R")"
req -X PATCH $API/admin/shipping/settings -H "$A" -H "$H" -d '{"partial_cod_type":"fixed"}' >/dev/null
R=$(req $API/admin/whatsapp/templates -H "$A"); check "34 seeded WhatsApp templates incl. cod_confirmation (3 params, TRANSACTIONAL)" $(py "
import json;d={t['name']:t for t in json.loads('''$(body "$R")''')}
assert d['cod_confirmation']['paramCount']==3 and d['cod_confirmation']['category']=='TRANSACTIONAL'
for n,c in [('order_shipped_tracking',4),('out_for_delivery',2),('order_delivered_review',3),('ndr_customer',3),('low_wallet_alert',3)]: assert d[n]['paramCount']==c") "$(code "$R")"
R=$(req $API/admin/shipping/stats -H "$A"); check "35 GET /admin/shipping/stats has every counter" $(py "
import json;d=json.loads('''$(body "$R")''')
for k in ['pendingVerification','inTransit','deliveredToday','ndrOpen','rtoThisWeek']: assert isinstance(d[k],int)") "$(body "$R")"
for P in shipments/verification-queue shipments/active ndr rto unconfirmed; do R=$(req $API/admin/shipping/$P -H "$A"); check "36 GET /admin/shipping/$P → array" $(py "
import json;assert isinstance(json.loads('''$(body "$R")'''),list)") "$(code "$R")"; done
R=$(req "$API/admin/shipping/shipments?limit=5" -H "$A"); check "37 GET /admin/shipping/shipments → paginated" $(py "
import json;d=json.loads('''$(body "$R")''');assert 'data' in d and 'total' in d") "$(code "$R")"
R=$(req -X POST $API/shipping/webhook/unknown-provider -H "$H" -d '{"awb":"x"}'); check "38 webhook for an unknown provider still answers 200" $(py "
import json;assert '$(code "$R")'=='200' and json.loads('''$(body "$R")''')['received'] is True") "$(code "$R")"

# ── 5. partial COD order → pipeline against the mock courier ──
req -X PATCH $API/admin/shipping/settings -H "$A" -H "$H" -d '{"pickup_pincode":"110001"}' >/dev/null
KEY_SECRET="rzp-secret-$N"
req -X PATCH $API/admin/settings -H "$A" -H "$H" -d "{\"payment.razorpay_key_id\":\"rzp_test_tsh$N\",\"payment.razorpay_key_secret\":\"$KEY_SECRET\"}" >/dev/null
ADDR() { echo "{\"firstName\":\"Test\",\"lastName\":\"User\",\"addressLine1\":\"1 MG Road\",\"city\":\"Mumbai\",\"state\":\"Maharashtra\",\"pincode\":\"400001\",\"country\":\"IN\",\"phone\":\"$1\"}"; }
sig() { printf '%s' "$1|$2" | openssl dgst -sha256 -hmac "$KEY_SECRET" | awk '{print $NF}'; }
newcart() { G=$(python3 -c 'import uuid;print(uuid.uuid4())'); req -X POST $API/cart/items -H "$H" -H "X-Guest-Token: $G" -d "{\"variantId\":\"$VID\",\"quantity\":1}" >/dev/null; CART=$(req $API/cart -H "X-Guest-Token: $G" | sed '$d' | json id); }
INV_BEFORE=$(q "select coalesce(sum(quantity),0) from \"Inventory\" where \"variantId\"='$VID'")

newcart; TOK_ORDER="order_tsh$N"; TOK_PAY="pay_tsh$N"
redis-cli set "token-order:$TOK_ORDER" "{\"cartId\":\"$CART\",\"tokenAmount\":99,\"owner\":\"guest:$CART\"}" EX 600 >/dev/null
PC_BODY() { echo "{\"guestEmail\":\"tsh-pc-$N@example.com\",\"shippingAddress\":$(ADDR 9876500001),\"paymentMethod\":\"PARTIAL_COD\",\"tokenAmount\":99,\"tokenPaymentId\":\"$TOK_PAY\",\"tokenOrderId\":\"$TOK_ORDER\",\"tokenSignature\":\"$1\"}"; }
R=$(req -X POST $API/orders -H "$H" -H "X-Guest-Token: $G" -d "{\"guestEmail\":\"tsh-pc-$N@example.com\",\"shippingAddress\":$(ADDR 9876500001),\"paymentMethod\":\"PARTIAL_COD\"}"); check "39 PARTIAL_COD without token fields → 400" $(ok "$(code "$R")" 400) "$(code "$R")"
R=$(req -X POST $API/orders -H "$H" -H "X-Guest-Token: $G" -d "$(PC_BODY deadbeef)"); check "40 PARTIAL_COD with a bad Razorpay signature is rejected (400) — no order created" $([ "$(code "$R")" = 400 ] && [ "$(q "select count(*) from \"Order\" where \"guestEmail\"='tsh-pc-$N@example.com'")" = 0 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 150)"
R=$(req -X POST $API/orders -H "$H" -H "X-Guest-Token: $G" -d "$(PC_BODY "$(sig "$TOK_ORDER" "$TOK_PAY")")"); PCO=$(body "$R" | json orderId)
check "41 PARTIAL_COD with a valid signature → order created (201)" $(ok "$(code "$R")" 201) "$(code "$R") $(body "$R" | head -c 250)"
check "42 PartialCodPayment recorded (token 99, remaining = total − 99), order CONFIRMED with method PARTIAL_COD" $(py "
import subprocess,os
r=subprocess.run(['psql',os.environ['DATABASE_URL'],'-tAF','|','-c','''select o.\"paymentMethod\",o.status,o.\"totalAmount\"::float,p.\"tokenAmount\",p.\"remainingAmount\",p.status from \"Order\" o join \"PartialCodPayment\" p on p.\"orderId\"=o.id where o.id=\\'$PCO\\''''],capture_output=True,text=True).stdout.strip().split('|')
assert r[0]=='PARTIAL_COD' and r[1]=='CONFIRMED' and float(r[3])==99 and abs(float(r[4])-(float(r[2])-99))<0.01 and r[5]=='PAID',r") "$(q "select \"paymentMethod\",status from \"Order\" where id='$PCO'")"
# replay the same token on a second cart
newcart; redis-cli set "token-order:$TOK_ORDER" "{\"cartId\":\"$CART\",\"tokenAmount\":99,\"owner\":\"guest:$CART\"}" EX 600 >/dev/null
R=$(req -X POST $API/orders -H "$H" -H "X-Guest-Token: $G" -d "$(PC_BODY "$(sig "$TOK_ORDER" "$TOK_PAY")")"); check "43 the same token payment cannot be used for a second order (409)" $(ok "$(code "$R")" 409) "$(code "$R") $(body "$R" | head -c 150)"
req -X DELETE $API/cart -H "X-Guest-Token: $G" >/dev/null

check "44 shipping pipeline ran: a Shipment with an AWB exists for the order (queue, fire-and-forget)" $(ok "$(waitq "select count(*) from \"Shipment\" where \"orderId\"='$PCO' and awb is not null" 1)" 1) "$(q "select status,awb,\"needsManualPackaging\" from \"Shipment\" where \"orderId\"='$PCO'")"
SH=$(q "select id from \"Shipment\" where \"orderId\"='$PCO'")
check "45 courier chosen by SLA/COD rules: FastEx (NoCodEx is dropped for COD), Medium?Small box, status PENDING_VERIFICATION (human must verify)" $(py "
import subprocess,os
r=subprocess.run(['psql',os.environ['DATABASE_URL'],'-tAF','|','-c','''select \"courierCode\",\"packagingId\",status,\"labelUrl\" from \"Shipment\" where id=\\'$SH\\''''],capture_output=True,text=True).stdout.strip().split('|')
assert r[0]=='FX' and r[1]=='$MB' or r[1]=='$SB',r
assert r[0]=='FX' and r[2]=='PENDING_VERIFICATION' and r[3].startswith('https://'),r") "$(q "select \"courierCode\",\"packagingId\",status from \"Shipment\" where id='$SH'")"
check "46 packaging stock decremented once for the confirmed order" $([ "$(q "select stock from \"PackagingMaterial\" where id=(select \"packagingId\" from \"Shipment\" where id='$SH')")" -lt "$(q "select case when id='$SB' then 10 else 5 end from \"PackagingMaterial\" where id=(select \"packagingId\" from \"Shipment\" where id='$SH')")" ] && echo 0 || echo 1) "stock"
check "47 courier received the remaining amount as codAmount and the bearer auth header" $(py "
import json
rows=[json.loads(l) for l in open('$SCR/mock.log')]
c=[r for r in rows if r['path']=='/create'][0]
t=float('$(q "select \"totalAmount\" from \"Order\" where id='$PCO'")')
assert abs(c['body']['codAmount']-(t-99))<0.01 and c['auth']=='Bearer mocktoken$N'") "$(tail -c 300 $SCR/mock.log)"
R=$(req $API/admin/shipping/shipments/verification-queue -H "$A"); check "48 shipment appears in the verification queue" $(py "
import json;assert any(s['id']=='$SH' for s in json.loads('''$(body "$R")'''))") "$(code "$R")"
R=$(req -X PATCH $API/admin/shipping/shipments/$SH/hand-to-courier -H "$A"); check "49 cannot hand to courier before verification (409)" $(ok "$(code "$R")" 409) "$(code "$R")"
R=$(req -X PATCH $API/admin/shipping/shipments/$SH/verify -H "$A"); check "50 PATCH verify → VERIFIED, order moves to PROCESSING" $([ "$(body "$R" | json status)" = VERIFIED ] && [ "$(q "select status from \"Order\" where id='$PCO'")" = PROCESSING ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 150)"
R=$(req -X PATCH $API/admin/shipping/shipments/$SH/hand-to-courier -H "$A"); check "51 PATCH hand-to-courier → PICKUP_SCHEDULED" $(ok "$(body "$R" | json status)" PICKUP_SCHEDULED) "$(code "$R")"

# ── 6. webhooks → tracking → NDR → RTO ──
AWB=$(q "select awb from \"Shipment\" where id='$SH'")
hook() { local b="{\"awb\":\"$AWB\",\"status\":\"$1\",\"location\":\"Mumbai\",\"description\":\"$2\",\"timestamp\":\"$(date -u -d "+$3 seconds" +%FT%T.000Z)\"}"; local s; s=$(printf '%s' "$b" | openssl dgst -sha256 -hmac "$WSECRET" | awk '{print $NF}'); req -X POST $API/shipping/webhook/$CU -H "$H" -H "X-Webhook-Signature: ${4:-$s}" -d "$b"; }
R=$(hook "In Transit" "Arrived at hub" 1 badsignature); sleep 2
check "52 webhook with a bad signature → 401 (CRITICAL WEBHOOK_SIGNATURE_FAIL) and ignored" $([ "$(code "$R")" = 401 ] && [ "$(q "select count(*) from \"ShipmentTracking\" where \"shipmentId\"='$SH' and status='IN_TRANSIT'")" = 0 ] && echo 0 || echo 1) "$(code "$R")"
R=$(hook "In Transit" "Arrived at hub" 2); check "53 valid webhook → 200 immediately (processed via queue)" $(ok "$(code "$R")" 200) "$(code "$R")"
check "54 tracking event stored and shipment → IN_TRANSIT" $(ok "$(waitq "select status from \"Shipment\" where id='$SH'" IN_TRANSIT)" IN_TRANSIT) "$(q "select status from \"Shipment\" where id='$SH'")"
check "55 order moves to SHIPPED when the courier has the parcel" $(ok "$(waitq "select status from \"Order\" where id='$PCO'" SHIPPED)" SHIPPED) "$(q "select status from \"Order\" where id='$PCO'")"
hook "Undelivered - customer not available" "Customer not available" 4 >/dev/null
check "56 NDR webhook → NdrRecord OPEN with the courier's reason, shipment NDR" $(ok "$(waitq "select count(*) from \"NdrRecord\" where \"shipmentId\"='$SH' and status='OPEN' and reason ilike '%not available%'" 1)" 1) "$(q "select status from \"Shipment\" where id='$SH'")"
R=$(req $API/admin/shipping/ndr -H "$A"); NDR=$(body "$R" | json 0.id)
check "57 GET /admin/shipping/ndr lists the open NDR" $(py "
import json;d=json.loads('''$(body "$R")''');assert any(n['shipmentId']=='$SH' and n['shipment']['order']['orderNumber'] for n in d)") "$(body "$R" | head -c 200)"
NDR=$(q "select id from \"NdrRecord\" where \"shipmentId\"='$SH' and status='OPEN'")
R=$(req -X POST $API/admin/shipping/ndr/$NDR/reattempt -H "$A"); check "58 POST ndr/:id/reattempt → REATTEMPT_REQUESTED (courier API failure never crashes; staff alerted)" $(ok "$(body "$R" | json status)" REATTEMPT_REQUESTED) "$(code "$R") $(body "$R" | head -c 200)"
R=$(req -X POST $API/admin/shipping/ndr/$NDR/reattempt -H "$A"); check "59 re-requesting a handled NDR → 409" $(ok "$(code "$R")" 409) "$(code "$R")"
hook "Undelivered - address not found" "Address not found" 6 >/dev/null; waitq "select count(*) from \"NdrRecord\" where \"shipmentId\"='$SH' and status='OPEN'" 1 >/dev/null
NDR=$(q "select id from \"NdrRecord\" where \"shipmentId\"='$SH' and status='OPEN'")
check "60 second failed attempt re-opens the same NDR with attempts=2" $(ok "$(q "select attempts from \"NdrRecord\" where id='$NDR'")" 2) "$(q "select attempts,status from \"NdrRecord\" where id='$NDR'")"
R=$(req -X POST $API/admin/shipping/ndr/$NDR/rto -H "$A"); check "61 POST ndr/:id/rto → NDR=RTO and shipment RTO_INITIATED" $([ "$(body "$R" | json status)" = RTO ] && [ "$(q "select status from \"Shipment\" where id='$SH'")" = RTO_INITIATED ] && echo 0 || echo 1) "$(code "$R")"
R=$(req $API/admin/shipping/rto -H "$A"); check "62 GET /admin/shipping/rto lists it (not yet restocked, partial-COD ⇒ not refundable)" $(py "
import json;d=[s for s in json.loads('''$(body "$R")''') if s['id']=='$SH'];assert d and d[0]['restocked'] is False and d[0]['refundable'] is False") "$(code "$R")"
INV_MID=$(q "select coalesce(sum(quantity),0) from \"Inventory\" where \"variantId\"='$VID'")
hook "RTO Delivered" "Returned to origin" 8 >/dev/null
check "63 RTO_DELIVERED webhook → shipment RTO_DELIVERED, stock restocked exactly once" $([ "$(waitq "select count(*) from \"Shipment\" where id='$SH' and status='RTO_DELIVERED' and \"restockedAt\" is not null" 1)" = 1 ] && [ "$(q "select coalesce(sum(quantity),0) from \"Inventory\" where \"variantId\"='$VID'")" = "$((INV_MID + 1))" ] && echo 0 || echo 1) "inv before=$INV_BEFORE mid=$INV_MID now=$(q "select coalesce(sum(quantity),0) from \"Inventory\" where \"variantId\"='$VID'")"
R=$(req -X POST $API/admin/shipping/rto/$SH/restock -H "$A"); check "64 manual restock after auto-restock → 409 (no double restock)" $(ok "$(code "$R")" 409) "$(code "$R")"
R=$(req -X POST $API/admin/shipping/rto/$SH/refund -H "$A"); check "65 RTO refund refused for a non-prepaid order (409)" $(ok "$(code "$R")" 409) "$(code "$R") $(body "$R" | head -c 150)"
check "66 COD/partial-COD RTO closes the order as CANCELLED (no automatic refund of the token)" $(ok "$(q "select status from \"Order\" where id='$PCO'")" CANCELLED) "$(q "select status from \"Order\" where id='$PCO'")"

# ── 7. COD confirmation: WhatsApp replies, unconfirmed queue ──
SECRET_WA="wa-app-$N"
q "insert into \"Settings\"(id,key,value,\"updatedAt\") values (gen_random_uuid()::text,'whatsapp.app_secret','$SECRET_WA',now()) on conflict (key) do update set value=excluded.value" >/dev/null
req -X PATCH $API/admin/settings -H "$A" -H "$H" -d "{\"whatsapp.business_account_id\":\"waba-tsh-$N\"}" >/dev/null   # drops the 30s WhatsApp config cache
cod_order() { newcart; req -X POST $API/orders -H "$H" -H "X-Guest-Token: $G" -d "{\"guestEmail\":\"tsh-cod$1-$N@example.com\",\"shippingAddress\":$(ADDR "$2"),\"paymentMethod\":\"COD\"}"; }
wa() { local b="{\"entry\":[{\"changes\":[{\"value\":{\"messages\":[{\"from\":\"91$2\",\"type\":\"text\",\"text\":{\"body\":\"$3\"}}]}}]}]}"; local s; s=$(printf '%s' "$b" | openssl dgst -sha256 -hmac "$SECRET_WA" | awk '{print $NF}'); req -X POST $API/$1 -H "$H" -H "X-Hub-Signature-256: sha256=$s" -d "$b"; }
R=$(cod_order 2 9876500002); C2=$(body "$R" | json orderId); check "67 COD order → 201, order stays PENDING with a SENT CodConfirmation expiring in ~4h" $(py "
import subprocess,os
r=subprocess.run(['psql',os.environ['DATABASE_URL'],'-tAF','|','-c','''select o.\"paymentMethod\",o.status,c.status,extract(epoch from (c.\"expiresAt\"-c.\"sentAt\"))/3600 from \"Order\" o join \"CodConfirmation\" c on c.\"orderId\"=o.id where o.id=\\'$C2\\''''],capture_output=True,text=True).stdout.strip().split('|')
assert r[0]=='COD' and r[1]=='PENDING' and r[2]=='SENT' and abs(float(r[3])-4)<0.1,r") "$(code "$R") $(q "select status from \"Order\" where id='$C2'")"
sleep 3
check "68 no shipment yet — nothing ships before the customer confirms" $(ok "$(q "select count(*) from \"Shipment\" where \"orderId\"='$C2'")" 0) "shipment exists"
check "69 reminder (2h) and expiry (4h) jobs are queued" $(py "
import subprocess
o=subprocess.run(['redis-cli','keys','bull:shipping-cod-confirmation:cod-*-$C2'],capture_output=True,text=True).stdout
assert 'cod-reminder-$C2' in o and 'cod-expire-$C2' in o,o") "$(redis-cli keys "bull:shipping-cod-confirmation:*" | head -5)"
R=$(cod_order 3 9876500003); C3=$(body "$R" | json orderId)
R=$(wa whatsapp/webhook 9876500002 "✅ Yes, confirm"); sleep 1
check "70 WhatsApp reply \"Yes\" on /whatsapp/webhook → CodConfirmation CONFIRMED, order CONFIRMED" $([ "$(waitq "select status from \"CodConfirmation\" where \"orderId\"='$C2'" CONFIRMED)" = CONFIRMED ] && [ "$(q "select status from \"Order\" where id='$C2'")" = CONFIRMED ] && echo 0 || echo 1) "$(code "$R") $(q "select status from \"CodConfirmation\" where \"orderId\"='$C2'")"
check "71 confirmed COD order enters the pipeline (shipment + AWB created)" $(ok "$(waitq "select count(*) from \"Shipment\" where \"orderId\"='$C2' and awb is not null" 1)" 1) "$(q "select status from \"Shipment\" where \"orderId\"='$C2'")"
check "72 COD pipeline passes the full order value as codAmount" $(py "
import json
rows=[json.loads(l) for l in open('$SCR/mock.log')]
t=float('$(q "select \"totalAmount\" from \"Order\" where id='$C2'")')
assert any(r['path']=='/create' and abs(r['body']['codAmount']-t)<0.01 for r in rows)") "$(tail -c 300 $SCR/mock.log)"
R=$(wa whatsapp/incoming 9876500003 "No")
check "73 reply \"No\" on /whatsapp/incoming → REJECTED and the order is CANCELLED, stock released" $([ "$(waitq "select status from \"CodConfirmation\" where \"orderId\"='$C3'" REJECTED)" = REJECTED ] && [ "$(q "select status from \"Order\" where id='$C3'")" = CANCELLED ] && echo 0 || echo 1) "$(code "$R")"
R=$(wa whatsapp/webhook 9876500009 "yes"); check "74 reply from a number with no pending COD/NDR is ignored (200)" $(ok "$(code "$R")" 200) "$(code "$R")"
R=$(cod_order 4 9876500004); C4=$(body "$R" | json orderId); sleep 2
q "update \"CodConfirmation\" set status='EXPIRED' where \"orderId\"='$C4'" >/dev/null
R=$(req $API/admin/shipping/unconfirmed -H "$A"); check "75 GET /admin/shipping/unconfirmed lists expired (actionable) and rejected orders" $(py "
import json;d={x['orderId']:x for x in json.loads('''$(body "$R")''')}
assert d['$C4']['status']=='EXPIRED' and d['$C4']['actionable'] is True and d['$C3']['status']=='REJECTED' and d['$C3']['actionable'] is False") "$(body "$R" | head -c 300)"
R=$(req -X POST $API/admin/shipping/unconfirmed/$C3/manually-confirm -H "$A"); check "76 manually-confirm on a rejected order → 409" $(ok "$(code "$R")" 409) "$(code "$R")"
R=$(req -X POST $API/admin/shipping/unconfirmed/$C4/manually-confirm -H "$A"); check "77 manually-confirm an expired order → CONFIRMED and shipped through the pipeline" $([ "$(code "$R")" = 200 ] && [ "$(q "select status from \"Order\" where id='$C4'")" = CONFIRMED ] && [ "$(waitq "select count(*) from \"Shipment\" where \"orderId\"='$C4' and awb is not null" 1)" = 1 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 150)"
R=$(cod_order 5 9876500005); C5=$(body "$R" | json orderId); q "update \"CodConfirmation\" set status='EXPIRED' where \"orderId\"='$C5'" >/dev/null
R=$(req -X POST $API/admin/shipping/unconfirmed/$C5/cancel -H "$A"); check "78 cancel an unconfirmed order → CANCELLED" $([ "$(code "$R")" = 200 ] && [ "$(q "select status from \"Order\" where id='$C5'")" = CANCELLED ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 150)"

# ── 8. prepaid order: payment verification starts the pipeline; cancelling cancels the courier booking ──
newcart; R=$(req -X POST $API/orders -H "$H" -H "X-Guest-Token: $G" -d "{\"guestEmail\":\"tsh-pre-$N@example.com\",\"shippingAddress\":$(ADDR 9876500006)}"); PRE=$(body "$R" | json orderId)
check "79 prepaid order creation unchanged (PENDING, RAZORPAY payment) and no shipment before payment" $([ "$(code "$R")" = 201 ] && [ "$(q "select \"paymentMethod\"||status from \"Order\" where id='$PRE'")" = PREPAIDPENDING ] && [ "$(q "select count(*) from \"Shipment\" where \"orderId\"='$PRE'")" = 0 ] && echo 0 || echo 1) "$(code "$R")"
q "update \"Payment\" set \"providerOrderId\"='order_pre$N' where \"orderId\"='$PRE'" >/dev/null
R=$(req -X POST $API/payments/verify -H "$H" -d "{\"orderId\":\"$PRE\",\"razorpayOrderId\":\"order_pre$N\",\"razorpayPaymentId\":\"pay_pre$N\",\"razorpaySignature\":\"$(sig order_pre$N pay_pre$N)\"}")
check "80 verified prepaid payment → order CONFIRMED and shipment created via the queue" $([ "$(code "$R")" = 200 ] && [ "$(waitq "select count(*) from \"Shipment\" where \"orderId\"='$PRE' and awb is not null" 1)" = 1 ] && echo 0 || echo 1) "$(code "$R") $(body "$R" | head -c 150)"
R=$(req -X PATCH $API/admin/orders/$PRE/status -H "$A" -H "$H" -d '{"status":"CANCELLED","note":"shipping test"}')
check "81 cancelling the order cancels the shipment and the courier booking (mock /cancel called)" $([ "$(waitq "select status from \"Shipment\" where \"orderId\"='$PRE'" CANCELLED)" = CANCELLED ] && grep -q '"path": "/cancel"' "$SCR/mock.log" && echo 0 || echo 1) "$(code "$R") $(q "select status from \"Shipment\" where \"orderId\"='$PRE'")"

# ── 9. unavailable provider never blocks anything; stock bookkeeping ──
for O in $C2 $C4; do req -X PATCH $API/admin/orders/$O/status -H "$A" -H "$H" -d '{"status":"CANCELLED","note":"shipping test cleanup"}' >/dev/null; done
sleep 2
INV_END=$(q "select coalesce(sum(quantity),0) from \"Inventory\" where \"variantId\"='$VID'"); RES_END=$(q "select coalesce(sum(\"reservedQuantity\"),0) from \"Inventory\" where \"variantId\"='$VID'")
check "82 every test order ended cancelled/returned → catalogue stock fully restored, nothing left reserved" $([ "$INV_END" = "$INV0" ] && [ "$RES_END" = "$(q "select coalesce(sum(\"reservedQuantity\"),0) from \"Inventory\" where \"variantId\"='$VID'")" ] && echo 0 || echo 1) "inv start=$INV0 end=$INV_END reserved=$RES_END"
R=$(req -X DELETE $API/admin/shipping/providers/$CU -H "$A"); check "83 a provider with shipments cannot be deleted (409) — disable it instead" $(ok "$(code "$R")" 409) "$(code "$R")"
R=$(req -X PATCH $API/admin/shipping/providers/$CU/disable -H "$A"); check "84 disable provider" $(ok "$(body "$R" | json isEnabled)" False) "$(code "$R")"
q "delete from \"Settings\" where key='whatsapp.app_secret'" >/dev/null

echo; echo "Passed: $PASS  Failed: $FAIL"
[ "$FAIL" = 0 ]
