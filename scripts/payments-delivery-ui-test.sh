#!/usr/bin/env bash
# Phase 5 "done when", in a real browser against the real API + DB:
#   COD ₹49 fee, partial COD 20%, free delivery above ₹999, Online primary
#   → admin screen shows it; product pincode check, cart nudge and checkout show the right options and totals; a COD order is
#     placed from the browser and stored with exactly those amounts.
# Needs: storefront on :3000, admin on :3002, API on :3001 (ci-test-all.sh starts them), seeded DB, psql, node + playwright.
SF=${SF:-http://localhost:3000}; AD=${AD:-http://localhost:3002}; API=${API:-http://localhost:3001/api/v1}
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
SHOT_DIR=${SHOT_DIR:-${LOG_DIR:-$(mktemp -d)}/payments-delivery-shots}; mkdir -p "$SHOT_DIR"
N=$(date +%s); H='Content-Type: application/json'
q() { psql "$DATABASE_URL" -tAc "$1"; }
json() { python3 -c "import sys,json
try: d=json.load(sys.stdin)
except Exception: print(''); sys.exit()
for k in sys.argv[1].split('.'): d=d.get(k) if isinstance(d,dict) else None
print('' if d is None else d)" "$1"; }

q "drop table if exists pdui_bak_pm; create table pdui_bak_pm as select * from \"PaymentMethodConfig\"" >/dev/null
q "drop table if exists pdui_bak_set; create table pdui_bak_set as select * from \"Settings\" where key='delivery.config'" >/dev/null
cleanup() {
  q "delete from \"PaymentMethodConfig\"; insert into \"PaymentMethodConfig\" select * from pdui_bak_pm; drop table pdui_bak_pm" >/dev/null
  q "delete from \"Settings\" where key='delivery.config'; insert into \"Settings\" select * from pdui_bak_set; drop table pdui_bak_set" >/dev/null
  redis-cli --scan --pattern "rl:*" | xargs -r redis-cli del >/dev/null 2>&1
}
trap cleanup EXIT
redis-cli --scan --pattern "rl:*" | xargs -r redis-cli del >/dev/null 2>&1

# ── the done-when configuration, through the admin API ──
A="Authorization: Bearer $(curl -s -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}' | json accessToken)"
PD="$API/admin/payments-delivery"
curl -s -o /dev/null -X PATCH $PD/methods/COD -H "$A" -H "$H" -d '{"isEnabled":true,"minOrderPaise":null,"maxOrderPaise":null,"blockedPincodes":[],"allowedPincodes":[],"blockedSegmentIds":[],"config":{"feeType":"FLAT","feeFlatPaise":4900,"feeLabel":"COD handling fee","dailyCapPerCustomer":null}}'
curl -s -o /dev/null -X PATCH $PD/methods/PARTIAL_COD -H "$A" -H "$H" -d '{"isEnabled":true,"minOrderPaise":null,"maxOrderPaise":null,"config":{"advanceType":"PERCENT","advancePercentBp":2000,"rounding":"NONE","applyCodFee":false}}'
curl -s -o /dev/null -X PATCH $PD/methods/ONLINE -H "$A" -H "$H" -d '{"isEnabled":true,"isPrimary":true,"config":{"prepaidDiscountType":"NONE"}}'
curl -s -o /dev/null -X POST $PD/methods/reorder -H "$A" -H "$H" -d '{"codes":["ONLINE","COD","PARTIAL_COD","UPI_QR","WALLET"]}'
curl -s -o /dev/null -X PUT $PD/delivery -H "$A" -H "$H" -d '{"config":{"mode":"FREE_ABOVE","flatPaise":4900,"freeAbovePaise":99900,"useZones":false,"express":{"enabled":false,"extraPaise":0,"etaText":"Express"},"defaultEtaText":"Delivered in 3-5 days"}}'

# ── a customer with a saved address ──
EMAIL="pdui$N@example.com"; PASSWORD='Test@123456'
TOK=$(curl -s -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Ui\",\"lastName\":\"Buyer\",\"email\":\"$EMAIL\",\"phone\":\"8$(printf '%09d' $((N % 1000000000)))\",\"password\":\"$PASSWORD\",\"marketingConsent\":false,\"whatsappConsent\":false}" | json accessToken)
curl -s -o /dev/null -X POST $API/customers/me/addresses -H "Authorization: Bearer $TOK" -H "$H" -d '{"firstName":"Ui","lastName":"Buyer","addressLine1":"1 MG Road","city":"Mumbai","state":"Maharashtra","pincode":"400001","country":"IN","phone":"9876543210","isDefault":true}'
q "update \"Inventory\" set quantity=greatest(quantity,500), \"reservedQuantity\"=0 where \"variantId\" in (select id from \"ProductVariant\" where \"productId\" in (select id from \"Product\" where slug in ('nutropact-multivitamin-daily','nutropact-whey-protein-gold')))" >/dev/null

export SF AD SHOT_DIR EMAIL PASSWORD DATABASE_URL N
export NODE_PATH="$(npm root -g 2>/dev/null):/usr/lib/node_modules${NODE_PATH:+:$NODE_PATH}"
node - <<'JS'
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const { SF, AD, SHOT_DIR, EMAIL, PASSWORD, DATABASE_URL } = process.env;
const sql = (s) => execFileSync('psql', [DATABASE_URL, '-tAc', s], { encoding: 'utf8' }).trim();
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) { pass++; console.log(`PASS  ${name}`); } else { fail++; console.log(`FAIL  ${name} :: ${String(detail).slice(0, 300)}`); } };
const text = async (loc) => ((await loc.count()) ? (await loc.first().innerText()).replace(/\s+/g, ' ').trim() : '');

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    // ═════════ admin: Settings → Payments & Delivery ═════════
    const actx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
    const a = await actx.newPage();
    const aerr = []; a.on('pageerror', (e) => aerr.push(String(e)));
    await a.goto(AD + '/login', { waitUntil: 'networkidle' });
    await a.fill('input[name=email]', 'admin@nutropact.com'); await a.fill('input[name=password]', 'Admin@123456');
    await a.click('button[type=submit]'); await a.waitForURL(/dashboard/, { timeout: 30000 }).catch(() => {});
    check('A1 admin login', /dashboard/.test(a.url()), a.url());
    const nav = a.locator('nav a[href="/settings/payments-delivery"]');
    check('A2 sidebar has a "Payments & Delivery" link', (await nav.count()) >= 1 && /Payments & Delivery/.test(await text(nav)), await text(nav));
    await nav.first().click(); await a.waitForURL(/payments-delivery/, { timeout: 15000 }).catch(() => {});
    await a.locator('[data-testid=method-ONLINE]').waitFor({ timeout: 20000 }).catch(() => {});
    const online = await text(a.locator('[data-testid=method-ONLINE]')), cod = await text(a.locator('[data-testid=method-COD]')), partial = await text(a.locator('[data-testid=method-PARTIAL_COD]'));
    check('A3 Online is listed first and marked Primary', /Primary/.test(online) && (await a.locator('li[data-testid^=method-]').first().getAttribute('data-testid')) === 'method-ONLINE', online);
    check('A4 COD row shows the ₹49 fee; partial COD shows the 20% advance', /Fee ₹49/.test(cod) && /Advance 20%/.test(partial), `${cod} | ${partial}`);
    check('A5 UPI QR is listed as coming soon; the wallet row is a tender (no primary), linked to NutroPact Cash settings', /Coming soon/.test(await text(a.locator('[data-testid=method-UPI_QR]'))) && (await a.locator('[data-testid=wallet-tender]').count()) === 1 && (await a.locator('[data-testid=method-WALLET] a[href="/wallet"]').count()) === 1 && !/Set as primary/.test(await text(a.locator('[data-testid=method-WALLET]'))));
    await a.screenshot({ path: `${SHOT_DIR}/admin-payment-methods.png`, fullPage: true });
    await a.getByRole('button', { name: 'Edit Cash on Delivery' }).click().catch(async () => { await a.locator('[data-testid=method-COD] button[aria-label^="Edit"]').click(); });
    const dlg = a.getByRole('dialog'); await dlg.waitFor({ timeout: 10000 }).catch(() => {});
    check('A6 COD editor: flat fee ₹49, line label, eligibility and segment fields', (await dlg.getByLabel('Fee (₹)').inputValue().catch(() => '')) === '49' && (await dlg.getByText('Blocked customer segments', { exact: false }).count()) >= 1 && (await dlg.getByLabel('Blocked pincodes').count()) === 1);
    await a.screenshot({ path: `${SHOT_DIR}/admin-cod-editor.png` });
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await a.locator('[data-testid=method-COD]').getByRole('button', { name: /Set as primary/ }).click();
    await a.waitForTimeout(1200);
    check('A7 "Set as primary" moves the badge to COD (one primary)', /Primary/.test(await text(a.locator('[data-testid=method-COD]'))) && !/Primary/.test(await text(a.locator('[data-testid=method-ONLINE]'))) && sql(`select string_agg(code::text,',') from "PaymentMethodConfig" where "isPrimary"`) === 'COD');
    await a.locator('[data-testid=method-ONLINE]').getByRole('button', { name: /Set as primary/ }).click();
    await a.waitForTimeout(1200);
    check('A8 Online set back as primary from the UI', sql(`select string_agg(code::text,',') from "PaymentMethodConfig" where "isPrimary"`) === 'ONLINE');
    await a.getByRole('tab', { name: 'Delivery charges' }).click();
    const freeAbove = a.getByLabel('Free delivery above (₹)');
    await freeAbove.waitFor({ timeout: 5000 }).catch(() => {});
    check('A9 delivery tab: "free above" ₹999, flat ₹49', (await freeAbove.inputValue().catch(() => '')) === '999' && (await a.getByLabel('Flat charge (₹)').inputValue().catch(() => '')) === '49');
    await a.screenshot({ path: `${SHOT_DIR}/admin-delivery-charges.png`, fullPage: true });
    await a.getByRole('tab', { name: 'Gateways' }).click();
    await a.locator('[data-testid^=gateway-]').first().waitFor({ timeout: 5000 }).catch(() => {});
    check('A10 gateways tab: 4 gateways with keys status and Test connection', (await a.locator('[data-testid^=gateway-]').count()) === 4 && (await a.getByRole('button', { name: 'Test connection' }).count()) === 4);
    await a.getByRole('tab', { name: 'Reports' }).click();
    await a.getByText('COD fee collected', { exact: false }).first().waitFor({ timeout: 10000 }).catch(() => {});
    check('A11 reports tab: COD fee collected + method table', (await a.getByText('COD fee collected', { exact: false }).count()) >= 1 && (await a.locator('table').count()) >= 1);
    await a.goto(AD + '/shipping/zones', { waitUntil: 'domcontentloaded' });
    await a.getByRole('button', { name: /Import CSV/ }).click();
    const imp = a.getByRole('dialog'); await imp.waitFor({ timeout: 10000 }).catch(() => {});
    await imp.getByRole('button', { name: 'Use sample' }).click(); await imp.getByRole('button', { name: 'Preview' }).click();
    await imp.locator('tbody tr').first().waitFor({ timeout: 10000 }).catch(() => {});
    check('A12 zones CSV import: preview lists 2 zones before anything is written', (await imp.locator('tbody tr').count()) === 2 && /Import 2 zone/.test(await text(imp.getByRole('button', { name: /^Import/ }))));
    await a.screenshot({ path: `${SHOT_DIR}/admin-zones-import-preview.png` });
    check('A13 no page errors in admin', aerr.length === 0, aerr.join(' | '));
    await actx.close();

    // ═════════ storefront, mobile ═════════
    const ctx = await browser.newContext({ ...devices['iPhone 13'] });
    const p = await ctx.newPage();
    const perr = []; p.on('pageerror', (e) => perr.push(String(e)));
    await p.goto(SF + '/account/login?next=/products/nutropact-multivitamin-daily', { waitUntil: 'networkidle' });
    await p.getByLabel('Email').fill(EMAIL); await p.getByLabel('Password').fill(PASSWORD);
    await p.getByRole('button', { name: 'Sign in' }).click();
    await p.waitForURL(/products\/nutropact-multivitamin-daily/, { timeout: 30000 }).catch(() => {});
    check('S1 customer signed in and on the ₹699 product page', /nutropact-multivitamin-daily/.test(p.url()), p.url());
    await p.locator('#pdp-pincode').fill('400001'); await p.getByRole('button', { name: 'Check' }).click();
    await p.locator('[data-testid=pincode-cod]').waitFor({ timeout: 10000 }).catch(() => {});
    const pc = await text(p.locator('[data-testid=pincode-checker]'));
    check('S2 product pincode check: ETA, ₹49 delivery (free above ₹999), COD with ₹49 fee', /Delivered in 3-5 days/.test(pc) && /Delivery ₹49 \(free above ₹999\)/.test(pc) && /Cash on delivery available · ₹49 handling fee/.test(pc), pc);
    await p.locator('[data-testid=pincode-checker]').scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${SHOT_DIR}/mobile-pdp-pincode.png` });
    await p.getByRole('button', { name: /Add to cart/i }).first().click();
    await p.waitForTimeout(1500);
    await p.goto(SF + '/cart', { waitUntil: 'domcontentloaded' });
    await p.locator('[data-testid=free-delivery-nudge]').waitFor({ timeout: 20000 }).catch(() => {});
    const nudge = await text(p.locator('[data-testid=free-delivery-nudge]'));
    check('S3 cart: "Add ₹300 more for free delivery" from the server rule', /Add ₹300 more for free delivery/.test(nudge), nudge);
    await p.screenshot({ path: `${SHOT_DIR}/mobile-cart-nudge.png`, fullPage: true });

    await p.goto(SF + '/checkout', { waitUntil: 'domcontentloaded' });
    await p.getByRole('button', { name: 'Continue to review' }).click({ timeout: 20000 });
    await p.getByRole('button', { name: 'Continue to payment' }).click();
    await p.locator('[data-testid=pm-ONLINE]').waitFor({ timeout: 15000 }).catch(() => {});
    const order = await p.locator('[data-testid=payment-methods] label[data-testid^=pm-]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    check('S4 checkout lists Online, COD, Partial COD — Online first (primary)', order.join(',') === 'pm-ONLINE,pm-COD,pm-PARTIAL_COD', order.join(','));
    const on = p.locator('[data-testid=pm-ONLINE]');
    check('S5 Online is preselected and marked Recommended', (await on.locator('input[type=radio]').isChecked()) && /Recommended/i.test(await text(on)));
    const t = async (id) => text(p.locator(`[data-testid=${id}]`));
    check('S6 Online: ₹748 now (₹699 + ₹49 delivery); summary total ₹748', /₹748 now/.test(await t('pm-ONLINE')) && /₹748/.test(await t('sum-total')) && /₹49/.test(await t('sum-delivery')), `${await t('pm-ONLINE')} | ${await t('sum-total')}`);
    check('S7 COD option: ₹797 on delivery incl. ₹49 COD handling fee', /₹797 on delivery · includes ₹49 COD handling fee/.test(await t('pm-COD')), await t('pm-COD'));
    check('S8 Partial COD option: pay ₹149.60 now · ₹598.40 on delivery', /Pay ₹149\.60 now · ₹598\.40 on delivery/.test(await t('pm-PARTIAL_COD')), await t('pm-PARTIAL_COD'));
    check('S8b no raw template placeholders or doubled ₹ in the payment options', !/\{\w+\}|₹₹/.test(await t('payment-methods')), await t('payment-methods'));
    await p.screenshot({ path: `${SHOT_DIR}/mobile-checkout-online.png`, fullPage: true });
    await p.locator('[data-testid=pm-PARTIAL_COD] input').check();
    await p.waitForFunction(() => /149\.60/.test(document.querySelector('[data-testid=sum-pay-now]')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {});
    check('S9 choosing partial COD: summary shows pay now ₹149.60 / on delivery ₹598.40, button says Pay ₹149.60', /₹149\.60/.test(await t('sum-pay-now')) && /₹598\.40/.test(await t('sum-due')) && /Pay ₹149\.60 & place order/.test(await t('place-order')), `${await t('sum-pay-now')} | ${await t('sum-due')} | ${await t('place-order')}`);
    await p.screenshot({ path: `${SHOT_DIR}/mobile-checkout-partial.png`, fullPage: true });
    await p.locator('[data-testid=pm-COD] input').check();
    await p.waitForFunction(() => /797/.test(document.querySelector('[data-testid=sum-total]')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {});
    check('S10 choosing COD: own "COD handling fee" line ₹49, total ₹797, pay on delivery ₹797', /COD handling fee ₹49/.test(await t('sum-cod-fee')) && /₹797/.test(await t('sum-total')) && /₹797/.test(await t('sum-due')), `${await t('sum-cod-fee')} | ${await t('sum-total')}`);
    await p.screenshot({ path: `${SHOT_DIR}/mobile-checkout-cod.png`, fullPage: true });
    await p.locator('[data-testid=place-order]').click();
    await p.waitForURL(/checkout\/success\//, { timeout: 30000 }).catch(() => {});
    const num = (p.url().match(/success\/([^/?#]+)/) ?? [])[1] ?? '';
    check('S11 COD order placed from the browser → success page', !!num, p.url());
    const row = num ? sql(`select "paymentMethod"||'|'||"shippingAmount"::text||'|'||"codFeePaise"||'|'||"totalAmount"::text||'|'||"codAmountPaise" from "Order" where "orderNumber"='${num}'`) : '';
    check('S12 stored order = what checkout showed: COD, ₹49 delivery, ₹49 fee, total ₹797, ₹797 to collect', row === 'COD|49.00|4900|797.00|79700', row);
    await p.screenshot({ path: `${SHOT_DIR}/mobile-order-success.png`, fullPage: true });

    // ₹2499 cart → above ₹999: free delivery everywhere
    await p.goto(SF + '/products/nutropact-whey-protein-gold', { waitUntil: 'domcontentloaded' });
    await p.getByRole('button', { name: /Add to cart/i }).first().click({ timeout: 20000 });
    await p.waitForTimeout(1500);
    await p.goto(SF + '/checkout', { waitUntil: 'domcontentloaded' });
    await p.getByRole('button', { name: 'Continue to review' }).click({ timeout: 20000 });
    await p.getByRole('button', { name: 'Continue to payment' }).click();
    await p.locator('[data-testid=pm-ONLINE]').waitFor({ timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => /2,499/.test(document.querySelector('[data-testid=pm-ONLINE]')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {});
    check('S13 ₹2,499 cart: delivery Free, Online ₹2,499, COD ₹2,548 (fee only)', /Free/.test(await t('sum-delivery')) && /₹2,499 now/.test(await t('pm-ONLINE')) && /₹2,548 on delivery/.test(await t('pm-COD')), `${await t('sum-delivery')} | ${await t('pm-ONLINE')} | ${await t('pm-COD')}`);
    await p.screenshot({ path: `${SHOT_DIR}/mobile-checkout-free-delivery.png`, fullPage: true });
    check('S14 no horizontal scroll on mobile checkout', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    check('S15 no page errors in the storefront', perr.length === 0, perr.join(' | '));
  } catch (e) { fail++; console.log('FAIL  unexpected error :: ' + (e && e.stack || e)); }
  finally { await browser.close(); }
  console.log(`\nPassed: ${pass}  Failed: ${fail}\nScreenshots: ${SHOT_DIR}`);
  process.exit(fail ? 1 : 0);
})();
JS
