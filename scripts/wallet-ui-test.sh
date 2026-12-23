#!/usr/bin/env bash
# Phase 6 in a real browser (Chromium) against the real API + DB:
#   storefront on an iPhone viewport: Account → Wallet (balances, expiry notice, history filters, add-money form, referral), checkout
#   "Use NutroPact Cash" (partial → full wallet payment), order shows the wallet line, cancel returns the money;
#   admin: sidebar link, dashboard + reconciliation, settings, customer → Wallet tab (manual credit with mandatory reason), CSV export.
# (A real gateway payment can't be driven in a headless browser — top-ups through the gateway are covered with a Cashfree mock in wallet-test.sh.)
# Needs: storefront :3000, admin :3002, API :3001 (ci-test-all.sh starts them), seeded DB, psql, node + playwright.
SF=${SF:-http://localhost:3000}; AD=${AD:-http://localhost:3002}; API=${API:-http://localhost:3001/api/v1}
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
SHOT_DIR=${SHOT_DIR:-${LOG_DIR:-$(mktemp -d)}/wallet-shots}; mkdir -p "$SHOT_DIR"
N=$(date +%s); H='Content-Type: application/json'
q() { psql "$DATABASE_URL" -tAc "$1"; }
json() { python3 -c "import sys,json
try: d=json.load(sys.stdin)
except Exception: print(''); sys.exit()
for k in sys.argv[1].split('.'): d=d.get(k) if isinstance(d,dict) else None
print('' if d is None else d)" "$1"; }

q "drop table if exists wui_bak_pm; create table wui_bak_pm as select * from \"PaymentMethodConfig\"" >/dev/null
q "drop table if exists wui_bak_set; create table wui_bak_set as select * from \"Settings\" where key='delivery.config'" >/dev/null
cleanup() {
  q "delete from \"PaymentMethodConfig\"; insert into \"PaymentMethodConfig\" select * from wui_bak_pm; drop table wui_bak_pm" >/dev/null
  q "delete from \"Settings\" where key='delivery.config'; insert into \"Settings\" select * from wui_bak_set; drop table wui_bak_set" >/dev/null
  redis-cli --scan --pattern "rl:*" | xargs -r redis-cli del >/dev/null 2>&1
}
trap cleanup EXIT
redis-cli --scan --pattern "rl:*" | xargs -r redis-cli del >/dev/null 2>&1

# ── configuration through the admin API ──
A="Authorization: Bearer $(curl -s -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}' | json accessToken)"
PD="$API/admin/payments-delivery"
curl -s -o /dev/null -X PATCH $PD/methods/ONLINE -H "$A" -H "$H" -d '{"isEnabled":true,"isPrimary":true,"config":{"prepaidDiscountType":"NONE"}}'
curl -s -o /dev/null -X PATCH $PD/methods/COD -H "$A" -H "$H" -d '{"isEnabled":true,"minOrderPaise":null,"maxOrderPaise":null,"blockedPincodes":[],"allowedPincodes":[],"blockedSegmentIds":[],"config":{"feeType":"FLAT","feeFlatPaise":4900,"feeLabel":"COD handling fee","dailyCapPerCustomer":null}}'
curl -s -o /dev/null -X PUT $PD/delivery -H "$A" -H "$H" -d '{"config":{"mode":"FREE_ABOVE","flatPaise":4900,"freeAbovePaise":99900,"useZones":false,"express":{"enabled":false,"extraPaise":0,"etaText":"Express"},"defaultEtaText":"Delivered in 3-5 days"}}'
CFG='{"topup":{"enabled":true,"minPaise":10000,"maxPaise":1000000,"bonusTiers":[{"minPaise":50000,"type":"FLAT","flatPaise":2500,"percentBp":0,"maxPaise":null}]},"usage":{"cashMaxPercentBp":10000,"promoMaxPercentBp":2000,"allowWithCod":true},"promo":{"expiryDays":90},"cashback":{"enabled":false,"percentBp":0,"capPaise":null,"minOrderPaise":null,"returnWindowDays":7},"refunds":{"defaultDestination":"WALLET"},"referral":{"enabled":true,"referrerRewardPaise":10000,"refereeRewardPaise":5000,"minOrderPaise":0},"birthday":{"enabled":false,"amountPaise":0,"expiryDays":30},"adminLimits":{"adminMaxPaise":500000}}'
curl -s -o /dev/null -X PUT $API/admin/wallet/settings -H "$A" -H "$H" -d "{\"enabled\":true,\"config\":$CFG}"

EMAIL="wui$N@example.com"; PASSWORD='Test@123456'
TOK=$(curl -s -X POST $API/auth/register -H "$H" -d "{\"firstName\":\"Wal\",\"lastName\":\"Buyer\",\"email\":\"$EMAIL\",\"phone\":\"8$(printf '%09d' $((N % 1000000000)))\",\"password\":\"$PASSWORD\",\"marketingConsent\":false,\"whatsappConsent\":false}" | json accessToken)
CUST=$(q "select id from \"Customer\" where email='$EMAIL'")
curl -s -o /dev/null -X POST $API/customers/me/addresses -H "Authorization: Bearer $TOK" -H "$H" -d '{"firstName":"Wal","lastName":"Buyer","addressLine1":"1 MG Road","city":"Mumbai","state":"Maharashtra","pincode":"400001","country":"IN","phone":"9876543210","isDefault":true}'
adj() { curl -s -o /dev/null -X POST $API/admin/customers/$CUST/wallet/adjust -H "$A" -H "$H" -d "{\"direction\":\"CREDIT\",\"bucket\":\"$1\",\"amountPaise\":$2,\"reason\":\"$3\"}"; }
adj CASH 50000 "ui test top-up"; adj PROMO 2500 "ui test welcome"
q "update \"WalletTransaction\" set \"expiresAt\"=now() + interval '5 days' where \"idempotencyKey\" like 'admin:%' and bucket='PROMO' and \"walletId\"=(select id from \"Wallet\" where \"customerId\"='$CUST')" >/dev/null
q "update \"Inventory\" set quantity=greatest(quantity,500), \"reservedQuantity\"=0 where \"variantId\" in (select id from \"ProductVariant\" where \"productId\" in (select id from \"Product\" where slug='nutropact-multivitamin-daily'))" >/dev/null
REFCODE=$(curl -s $API/wallet/me -H "Authorization: Bearer $TOK" | json referral.code)

export SF AD SHOT_DIR EMAIL PASSWORD DATABASE_URL N CUST REFCODE
export NODE_PATH="$(npm root -g 2>/dev/null):/usr/lib/node_modules${NODE_PATH:+:$NODE_PATH}"
node - <<'JS'
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const { SF, AD, SHOT_DIR, EMAIL, PASSWORD, DATABASE_URL, CUST, REFCODE, N } = process.env;
const NOTE = `goodwill from the UI test ${N}`;
const sql = (s) => execFileSync('psql', [DATABASE_URL, '-tAc', s], { encoding: 'utf8' }).trim();
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) { pass++; console.log(`PASS  ${name}`); } else { fail++; console.log(`FAIL  ${name} :: ${String(detail).slice(0, 300)}`); } };
const text = async (loc) => ((await loc.count()) ? (await loc.first().innerText()).replace(/\s+/g, ' ').trim() : '');
const bal = () => sql(`select "cashBalancePaise"||'|'||"promoBalancePaise" from "Wallet" where "customerId"='${CUST}'`);

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    // ═════════ storefront, mobile ═════════
    const ctx = await browser.newContext({ ...devices['iPhone 13'] });
    const p = await ctx.newPage();
    const perr = []; p.on('pageerror', (e) => perr.push(String(e)));
    await p.goto(SF + '/account/login?next=/account/wallet', { waitUntil: 'networkidle' });
    await p.getByLabel('Email').fill(EMAIL); await p.getByLabel('Password').fill(PASSWORD);
    await p.getByRole('button', { name: 'Sign in' }).click();
    await p.waitForURL(/account\/wallet/, { timeout: 30000 }).catch(() => {});
    await p.locator('[data-testid=wallet-page]').waitFor({ timeout: 20000 }).catch(() => {});
    check('S1 signed in, on Account → Wallet', /account\/wallet/.test(p.url()), p.url());
    const t = async (id) => text(p.locator(`[data-testid=${id}]`));
    check('S2 balances: ₹525 total = ₹500 cash + ₹25 promo', /₹525/.test(await t('wallet-balance')) && /₹500/.test(await t('wallet-cash')) && /₹25/.test(await t('wallet-promo')), `${await t('wallet-balance')} ${await t('wallet-cash')} ${await t('wallet-promo')}`);
    check('S3 expiry notice shows the ₹25 promo and its date', /₹25 expires on/.test(await t('expiring')), await t('expiring'));
    check('S4 "Wallet" link is in the account menu', (await p.locator('nav[aria-label=Account] a[href="/account/wallet"]').count()) === 1);
    await p.locator('[data-testid=wallet-history] li').first().waitFor({ timeout: 10000 }).catch(() => {});
    check('S5 history lists both credits', (await p.locator('[data-testid=wallet-history] li').count()) === 2 && /\+₹500/.test(await t('wallet-history')) && /\+₹25/.test(await t('wallet-history')), await t('wallet-history'));
    await p.getByRole('button', { name: 'Promo', exact: true }).click();
    await p.waitForFunction(() => document.querySelectorAll('[data-testid=wallet-history] li').length === 1, null, { timeout: 10000 }).catch(() => {});
    check('S6 history filter "Promo" shows only the ₹25 credit', (await p.locator('[data-testid=wallet-history] li').count()) === 1 && /Promo/.test(await t('wallet-history')) && !/\+₹500/.test(await t('wallet-history')), await t('wallet-history'));
    await p.getByRole('button', { name: 'Money out', exact: true }).click();
    await p.waitForTimeout(800);
    check('S7 history filter "Money out" is empty for now', (await p.locator('[data-testid=wallet-history]').count()) === 0 && /No activity yet/.test(await text(p.locator('section[aria-label="Wallet history"]'))));
    await p.getByRole('button', { name: 'All', exact: true }).click(); await p.getByRole('button', { name: 'Cash + promo', exact: true }).click();
    const amt = p.getByLabel('Amount (₹)');
    await amt.fill('50');
    check('S8 add money below the ₹100 minimum keeps the button disabled', await p.getByRole('button', { name: /Add money|Add ₹/ }).last().isDisabled());
    await amt.fill('500');
    await p.locator('[data-testid=topup-bonus]').waitFor({ timeout: 5000 }).catch(() => {});
    check('S9 top-up of ₹500 previews the ₹25 bonus and enables "Add ₹500"', /₹25 extra/.test(await t('topup-bonus')) && !(await p.getByRole('button', { name: 'Add ₹500' }).isDisabled()), await t('topup-bonus'));
    check('S10 referral section shows the code and invite rewards', (await t('referral-code')) === REFCODE && /₹50/.test(await t('referral')) && /₹100/.test(await t('referral')), await t('referral'));
    await p.screenshot({ path: `${SHOT_DIR}/mobile-wallet.png`, fullPage: true });
    check('S11 no horizontal scroll on the mobile wallet page', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

    // checkout: partial wallet
    await p.goto(SF + '/products/nutropact-multivitamin-daily', { waitUntil: 'domcontentloaded' });
    await p.getByRole('button', { name: /Add to cart/i }).first().click({ timeout: 20000 });
    await p.waitForTimeout(1500);
    await p.goto(SF + '/checkout', { waitUntil: 'domcontentloaded' });
    await p.getByRole('button', { name: 'Continue to review' }).click({ timeout: 20000 });
    await p.getByRole('button', { name: 'Continue to payment' }).click();
    await p.locator('[data-testid=pm-ONLINE]').waitFor({ timeout: 15000 }).catch(() => {});
    await p.locator('[data-testid=use-wallet]').waitFor({ timeout: 10000 }).catch(() => {});
    check('S12 checkout offers "Use NutroPact Cash" with the ₹525 balance (off by default)', /Use NutroPact Cash/.test(await t('use-wallet')) && /₹525/.test(await t('use-wallet')) && !(await p.locator('[data-testid=use-wallet] input').isChecked()), await t('use-wallet'));
    check('S13 without the toggle Online is ₹748 now', /₹748 now/.test(await t('pm-ONLINE')), await t('pm-ONLINE'));
    await p.locator('[data-testid=use-wallet] input').check();
    await p.waitForFunction(() => /₹223 now/.test(document.querySelector('[data-testid=pm-ONLINE]')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {});
    check('S14 with the toggle: ₹525 from the wallet, Online is ₹223 now', /₹525 will be paid from your wallet/.test(await t('wallet-applied')) && /₹223 now/.test(await t('pm-ONLINE')), `${await t('wallet-applied')} | ${await t('pm-ONLINE')}`);
    check('S15 summary: total ₹748, wallet −₹525, pay now ₹223', /₹748/.test(await t('sum-total')) && /−₹525/.test(await t('sum-wallet')) && /₹223/.test(await t('sum-pay-now')), `${await t('sum-total')} | ${await t('sum-wallet')} | ${await t('sum-pay-now')}`);
    check('S16 COD with the wallet: ₹223 on delivery incl. fee (₹748 + ₹49 − ₹525 = ₹272)', /₹272 on delivery/.test(await t('pm-COD')), await t('pm-COD'));
    check('S17 place-order button says Pay ₹223', /Pay ₹223/.test(await t('place-order')), await t('place-order'));
    await p.screenshot({ path: `${SHOT_DIR}/mobile-checkout-wallet-partial.png`, fullPage: true });

    // full wallet: top up the account from the admin API, reload
    const A = 'Authorization: Bearer ' + execFileSync('bash', ['-c', `curl -s -X POST http://localhost:3001/api/v1/admin/auth/login -H 'Content-Type: application/json' -d '{"email":"admin@nutropact.com","password":"Admin@123456"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['accessToken'])"`], { encoding: 'utf8' }).trim();
    execFileSync('curl', ['-s', '-o', '/dev/null', '-X', 'POST', `http://localhost:3001/api/v1/admin/customers/${CUST}/wallet/adjust`, '-H', A, '-H', 'Content-Type: application/json', '-d', JSON.stringify({ direction: 'CREDIT', bucket: 'CASH', amountPaise: 50000, reason: 'ui test more cash' })]);
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.getByRole('button', { name: 'Continue to review' }).click({ timeout: 20000 }).catch(() => {});
    await p.getByRole('button', { name: 'Continue to payment' }).click({ timeout: 20000 }).catch(() => {});
    await p.locator('[data-testid=use-wallet] input').waitFor({ timeout: 15000 }).catch(() => {});
    await p.locator('[data-testid=use-wallet] input').check();
    await p.locator('[data-testid=wallet-covers-all]').waitFor({ timeout: 15000 }).catch(() => {});
    check('S18 wallet covers the whole order: payment methods hidden, "pays for this whole order"', /pays for this whole order/.test(await t('wallet-covers-all')) && !(await p.locator('[data-testid=payment-methods]').isVisible()), await t('wallet-covers-all'));
    check('S19 button says "Place order · paid with NutroPact Cash"', /paid with NutroPact Cash/.test(await t('place-order')), await t('place-order'));
    await p.screenshot({ path: `${SHOT_DIR}/mobile-checkout-wallet-full.png`, fullPage: true });
    const before = bal();
    await p.locator('[data-testid=place-order]').click();
    await p.waitForURL(/checkout\/success\//, { timeout: 30000 }).catch(() => {});
    const num = (p.url().match(/success\/([^/?#]+)/) ?? [])[1] ?? '';
    check('S20 order placed with the wallet only → success page, no gateway window', !!num, p.url());
    const row = num ? sql(`select "paymentMethod"||'|'||status||'|'||"paymentStatus"||'|'||"walletPaise"||'|'||"totalAmount"::text from "Order" where "orderNumber"='${num}'`) : '';
    check('S21 stored order: WALLET, CONFIRMED, PAID, ₹748 from the wallet', row === 'WALLET|CONFIRMED|PAID|74800|748.00', row);
    const after = bal().split('|').map(Number), b0 = before.split('|').map(Number);
    check('S22 wallet debited exactly ₹748 (promo ₹25 first, then cash)', (b0[0] + b0[1]) - (after[0] + after[1]) === 74800 && b0[1] - after[1] === 2500, `${before} → ${bal()}`);
    await p.screenshot({ path: `${SHOT_DIR}/mobile-order-success-wallet.png`, fullPage: true });
    await p.goto(SF + `/account/orders/${num}`, { waitUntil: 'domcontentloaded' });
    await p.locator('[data-testid=order-wallet]').waitFor({ timeout: 15000 }).catch(() => {});
    check('S23 order page shows "Paid with NutroPact Cash −₹748"', /Paid with NutroPact Cash/.test(await t('order-wallet')) && /₹748/.test(await t('order-wallet')), await t('order-wallet'));
    p.once('dialog', (d) => d.accept());
    await p.getByRole('button', { name: 'Cancel order' }).click();
    await p.waitForFunction(() => /cancelled/i.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
    const refunded = sql(`select coalesce(sum("amountPaise"),0) from "WalletTransaction" where type='CREDIT_REFUND' and "referenceId"=(select id from "Order" where "orderNumber"='${num}')`);
    check('S24 cancelling returns the ₹748 to the wallet (cash ₹723 + promo ₹25)', refunded === '74800' && (bal().split('|').map(Number).reduce((a, b) => a + b, 0)) === b0[0] + b0[1], `${refunded} ${bal()}`);
    await p.goto(SF + '/account/wallet', { waitUntil: 'domcontentloaded' });
    await p.locator('[data-testid=wallet-history] li').first().waitFor({ timeout: 15000 }).catch(() => {});
    check('S25 history shows "Used on an order" and the "Refund" entries', /Used on an order/.test(await t('wallet-history')) && /Refund/.test(await t('wallet-history')), await t('wallet-history'));
    await p.screenshot({ path: `${SHOT_DIR}/mobile-wallet-after-refund.png`, fullPage: true });
    const rctx = await browser.newContext({ ...devices['iPhone 13'] }); const rp = await rctx.newPage();
    await rp.goto(SF + `/account/register?ref=${REFCODE}`, { waitUntil: 'domcontentloaded' });
    await rp.locator('[data-testid=ref-note]').waitFor({ timeout: 15000 }).catch(() => {});
    check('S26 invite link /account/register?ref=CODE shows "invited with code"', new RegExp(REFCODE).test(await text(rp.locator('[data-testid=ref-note]'))), await text(rp.locator('[data-testid=ref-note]')));
    await rp.screenshot({ path: `${SHOT_DIR}/mobile-register-invite.png`, fullPage: true });
    await rctx.close();
    check('S27 no page errors in the storefront', perr.length === 0, perr.join(' | '));

    // ═════════ admin ═════════
    const actx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
    const a = await actx.newPage();
    const aerr = []; a.on('pageerror', (e) => aerr.push(String(e)));
    await a.goto(AD + '/login', { waitUntil: 'networkidle' });
    await a.fill('input[name=email]', 'admin@nutropact.com'); await a.fill('input[name=password]', 'Admin@123456');
    await a.click('button[type=submit]'); await a.waitForURL(/dashboard/, { timeout: 30000 }).catch(() => {});
    check('A1 admin login', /dashboard/.test(a.url()), a.url());
    const nav = a.locator('nav a[href="/wallet"]');
    check('A2 sidebar has a "NutroPact Cash" link', (await nav.count()) >= 1 && /NutroPact Cash/.test(await text(nav)), await text(nav));
    await nav.first().click(); await a.waitForURL(/\/wallet/, { timeout: 15000 }).catch(() => {});
    await a.locator('[data-testid=reconcile]').waitFor({ timeout: 20000 }).catch(() => {});
    check('A3 dashboard: liability cards and "ledger reconciles"', /Total liability/.test(await text(a.locator('main'))) && /Ledger reconciles/.test(await text(a.locator('[data-testid=reconcile]'))), await text(a.locator('[data-testid=reconcile]')));
    await a.screenshot({ path: `${SHOT_DIR}/admin-wallet-dashboard.png`, fullPage: true });
    await a.getByRole('tab', { name: 'Settings' }).click();
    await a.getByLabel('Name shown to customers').waitFor({ timeout: 10000 }).catch(() => {});
    check('A4 settings tab: name, top-up limits, bonus tier, promo cap 20%, refund destination = wallet', (await a.getByLabel('Name shown to customers').inputValue().catch(() => '')) === 'NutroPact Cash' && (await a.getByLabel('Minimum top-up (₹)').inputValue().catch(() => '')) === '100' && (await a.getByLabel('Promo balance: max share of an order (%)').inputValue().catch(() => '')) === '20' && /NutroPact Cash \(instant\)/.test(await a.getByLabel('Default destination for online-paid refunds').evaluate((e) => e.options[e.selectedIndex].text).catch(() => '')));
    check('A4b settings: "Who can see and use it" (Everyone / Staff only) and "Unpaid orders" release time (60 min) are there', (await a.getByLabel('Who can see and use it').inputValue().catch(() => '')) === 'EVERYONE' && (await a.getByLabel('Release after (minutes, 15–1440)').inputValue().catch(() => '')) === '60' && (await a.getByRole('option', { name: /Staff accounts only/ }).count()) === 1);
    await a.getByLabel('Minimum top-up (₹)').fill('200');
    await a.getByRole('button', { name: 'Save wallet settings' }).click();
    await a.waitForTimeout(1500);
    check('A5 saving settings from the UI persists (min top-up ₹200) and is audit-logged', sql(`select config->'topup'->>'minPaise' from "PaymentMethodConfig" where code='WALLET'`) === '20000' && Number(sql(`select count(*) from "AuditLog" where action='WALLET_SETTINGS' and "createdAt" > now() - interval '2 minutes'`)) >= 1, sql(`select config->'topup' from "PaymentMethodConfig" where code='WALLET'`));
    await a.screenshot({ path: `${SHOT_DIR}/admin-wallet-settings.png`, fullPage: true });
    await a.getByLabel('Minimum top-up (₹)').fill('100'); await a.getByRole('button', { name: 'Save wallet settings' }).click(); await a.waitForTimeout(1200);

    await a.goto(AD + `/customers/${CUST}`, { waitUntil: 'domcontentloaded' });
    await a.getByRole('tab', { name: 'Wallet' }).click({ timeout: 20000 });
    await a.locator('[data-testid=wallet-total]').waitFor({ timeout: 15000 }).catch(() => {});
    check('A6 customer → Wallet tab shows the live balance', /₹/.test(await text(a.locator('[data-testid=wallet-total]'))) && (await text(a.locator('[data-testid=wallet-total]'))).replace(/[^\d.]/g, '') === String(bal().split('|').map(Number).reduce((x, y) => x + y, 0) / 100), `${await text(a.locator('[data-testid=wallet-total]'))} vs ${bal()}`);
    await a.getByRole('button', { name: 'Add / take money' }).click();
    const dlg = a.getByRole('dialog'); await dlg.waitFor({ timeout: 10000 }).catch(() => {});
    await dlg.getByLabel('Amount (₹)').fill('75');
    check('A7 adjust dialog: confirm stays disabled until a reason is typed', await dlg.getByRole('button', { name: 'Add money' }).isDisabled());
    await dlg.getByLabel('Reason (required)').fill(NOTE);
    const b1 = bal().split('|').map(Number).reduce((x, y) => x + y, 0);
    await dlg.getByRole('button', { name: 'Add money' }).click();
    await a.waitForFunction(() => !document.querySelector('[role=dialog]'), null, { timeout: 15000 }).catch(() => {});
    check('A8 ₹75 credit applied once, with the reason, and audit-logged', bal().split('|').map(Number).reduce((x, y) => x + y, 0) === b1 + 7500 && sql(`select count(*) from "WalletTransaction" where note='${NOTE}'`) === '1' && Number(sql(`select count(*) from "AuditLog" where action='WALLET_CREDIT' and "entityId"='${CUST}'`)) >= 2, bal());
    await a.getByText(NOTE).first().waitFor({ timeout: 10000 }).catch(() => {});
    check('A9 the ledger and audit log on the page show the new credit', (await a.getByText(NOTE).count()) >= 1);
    await a.screenshot({ path: `${SHOT_DIR}/admin-customer-wallet.png`, fullPage: true });
    // freeze from the UI
    await a.getByRole('button', { name: /Freeze/ }).click();
    const fd = a.getByRole('dialog'); await fd.getByLabel('Reason (required)').fill('ui test freeze');
    await fd.getByRole('button', { name: 'Freeze', exact: true }).click(); await a.waitForTimeout(1500);
    check('A10 freeze with a reason: wallet frozen', sql(`select status from "Wallet" where "customerId"='${CUST}'`) === 'FROZEN');
    await a.getByRole('button', { name: /Unfreeze/ }).click(); await a.waitForTimeout(1500);
    check('A11 unfreeze', sql(`select status from "Wallet" where "customerId"='${CUST}'`) === 'ACTIVE');
    // order page
    const orderId = sql(`select id from "Order" where "paymentMethod"='WALLET' and "customerId"='${CUST}' order by "createdAt" desc limit 1`);
    await a.goto(AD + `/orders/${orderId}`, { waitUntil: 'domcontentloaded' });
    await a.locator('[data-testid=payment-method]').waitFor({ timeout: 15000 }).catch(() => {});
    check('A12 order page: method "NutroPact Cash" with the cash + promo split', /NutroPact Cash/.test(await text(a.locator('[data-testid=payment-method]'))) && (await a.locator('[data-testid=wallet-paid]').count()) === 1, await text(a.locator('[data-testid=payment-method]')));
    await a.screenshot({ path: `${SHOT_DIR}/admin-order-wallet.png`, fullPage: true });
    // transactions + CSV
    await a.goto(AD + '/wallet', { waitUntil: 'domcontentloaded' });
    await a.getByRole('tab', { name: 'Transactions' }).click();
    await a.getByRole('button', { name: /Export CSV/ }).waitFor({ timeout: 15000 });
    const [dl] = await Promise.all([a.waitForEvent('download', { timeout: 20000 }), a.getByRole('button', { name: /Export CSV/ }).click()]);
    const fs = require('fs'); const path = `${SHOT_DIR}/ledger.csv`; await dl.saveAs(path);
    const csv = fs.readFileSync(path, 'utf8');
    check('A13 CSV export downloads the ledger with header and rows', csv.startsWith('createdAt,customerId,email,type') && csv.trim().split('\n').length >= 6 && csv.includes(EMAIL), csv.slice(0, 200));
    check('A14 payment-method list: wallet row has no "Set as primary" and links to NutroPact Cash settings', (await (async () => { await a.goto(AD + '/settings/payments-delivery', { waitUntil: 'domcontentloaded' }); await a.locator('[data-testid=method-WALLET]').waitFor({ timeout: 15000 }).catch(() => {}); return (await a.locator('[data-testid=method-WALLET] a[href="/wallet"]').count()) === 1 && !/Set as primary/.test(await text(a.locator('[data-testid=method-WALLET]'))); })()));
    check('A15 no page errors in admin', aerr.length === 0, aerr.join(' | '));
  } catch (e) { fail++; console.log('FAIL  unexpected error :: ' + (e && e.stack || e)); }
  finally { await browser.close(); }
  console.log(`\nPassed: ${pass}  Failed: ${fail}\nScreenshots: ${SHOT_DIR}`);
  process.exit(fail ? 1 : 0);
})();
JS
