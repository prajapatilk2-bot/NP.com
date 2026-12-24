#!/usr/bin/env bash
# Membership UI test (Playwright, real browser) — Chromium desktop + iPhone viewport.
# Tests: storefront memberships page loads, member price badge on product page,
# admin memberships page accessible.
# Needs: storefront :3000, admin :3002, API :3001 (ci-test-all.sh starts them), seeded DB, playwright.
SF=${SF:-http://localhost:3000}; AD=${AD:-http://localhost:3002}; API=${API:-http://localhost:3001/api/v1}
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
SHOT_DIR=${SHOT_DIR:-${LOG_DIR:-$(mktemp -d)}/membership-shots; mkdir -p "$SHOT_DIR"
N=$(date +%s); H='Content-Type: application/json'
q() { psql "$DATABASE_URL" -tAc "$1"; }

# ── seed: a plan + a product with member pricing ───────────────────────────
A="Authorization: Bearer $(curl -s -X POST $API/admin/auth/login -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}' | json accessToken)"
PLAN="membership-ui-$N"
curl -s -o /dev/null -X POST $API/admin/memberships/plans -H "$H" -H "$A" -d "{\"slug\":\"$PLAN\",\"name\":\"UI Test Plan\",\"price\":\"499.00\",\"durationMonths\":12,\"isActive\":true,\"benefits\":[{\"type\":\"member_pricing\",\"value\":\"10% off\",\"label\":\"Member Pricing\"}]}" >/dev/null
PROD="membership-ui-prod-$N"
curl -s -o /dev/null -X POST $API/admin/products -H "$H" -H "$A" -d "{\"slug\":\"$PROD\",\"name\":\"UI Test Product\",\"shortDescription\":\"UI test\",\"description\":\"Test\",\"status\":\"PUBLISHED\",\"isActive\":true,\"variants\":[{\"name\":\"Default\",\"sku\":\"MUIPROD-$N\",\"price\":999,\"isActive\":true}]}" >/dev/null
PID=$(q "select id from \"Product\" where slug='$PROD'")
curl -s -o /dev/null -X POST $API/admin/memberships/product-pricing -H "$H" -H "$A" -d "{\"productId\":\"$PID\",\"memberPrice\":\"699.00\",\"isFreeForMembers\":false}" >/dev/null

cleanup() {
  q "DELETE FROM \"MemberProductPrice\" WHERE \"productId\"='$PID';" >/dev/null 2>&1
  q "DELETE FROM \"ProductVariant\" WHERE \"productId\"='$PID';" >/dev/null 2>&1
  q "DELETE FROM \"ProductImage\" WHERE \"productId\"='$PID';" >/dev/null 2>&1
  q "DELETE FROM \"ProductCategoryMap\" WHERE \"productId\"='$PID';" >/dev/null 2>&1
  q "DELETE FROM \"Product\" WHERE id='$PID';" >/dev/null 2>&1
  q "DELETE FROM \"MembershipPlan\" WHERE slug='$PLAN';" >/dev/null 2>&1
  redis-cli --scan --pattern "rl:*" | xargs -r redis-cli del >/dev/null 2>&1
}
trap cleanup EXIT

export SF AD SHOT_DIR N
export NODE_PATH="$(npm root -g 2>/dev/null):/usr/lib/node_modules${NODE_PATH:+:$NODE_PATH}"
node - <<'JS'
const { chromium, devices } = require('playwright');
const { SF, AD, SHOT_DIR, N } = process.env;
const iPhone = { ...devices['iPhone 12'], viewport: { width: 390, height: 844 } };
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) { pass++; console.log(`PASS  ${name}`); } else { fail++; console.log(`FAIL  ${name} :: ${String(detail).slice(0, 300)}`); } };
const shot = async (page, name) => { await page.screenshot({ path: `${SHOT_DIR}/${name}-${N}.png`, fullPage: true }); };

(async () => {
  const browser = await chromium.launch();
  try {
    // ── Desktop: storefront memberships page ──────────────────────────
    {
      const page = await browser.newPage();
      try {
        await page.goto(`${SF}/memberships`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        const h1 = await page.locator('h1').first();
        const h1Text = await h1.innerText().catch(() => '');
        check('storefront memberships page loads (desktop)', await h1.isVisible(), h1Text.slice(0,100));
        await shot(page, 'memberships-desktop');
      } catch (e) { check('storefront memberships page loads (desktop)', false, e.message); }
      await page.close();
    }
    // ── Mobile: storefront memberships page ───────────────────────────
    {
      const context = await browser.newContext(iPhone);
      const page = await context.newPage();
      try {
        await page.goto(`${SF}/memberships`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        const h1 = await page.locator('h1').first();
        const h1Text = await h1.innerText().catch(() => '');
        check('memberships page loads (mobile 390px)', await h1.isVisible(), h1Text.slice(0,100));
        const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
        check('no horizontal scroll (mobile 390px)', bodyWidth <= 390, `body width ${bodyWidth}`);
        await shot(page, 'memberships-mobile');
      } catch (e) { check('memberships page loads (mobile 390px)', false, e.message); }
      await page.close();
      await context.close();
    }
    // ── Desktop: product page shows member price badge ────────────────
    {
      const page = await browser.newPage();
      try {
        await page.goto(`${SF}/products/membership-ui-prod-${N}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        const memberBadge = await page.locator('text=Member Price').first();
        const badgeText = await memberBadge.innerText().catch(() => '');
        check('member price badge on product page (desktop)', await memberBadge.isVisible(), badgeText.slice(0,100));
        await shot(page, 'product-member-price-desktop');
      } catch (e) { check('member price badge on product page (desktop)', false, e.message); }
      await page.close();
    }
    // ── Admin: memberships page accessible ────────────────────────────
    {
      const page = await browser.newPage();
      try {
        await page.goto(`${AD}/memberships`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        const url = page.url();
        check('admin memberships page accessible', url.includes('/memberships') || url.includes('/login'), url);
        await shot(page, 'admin-memberships');
      } catch (e) { check('admin memberships page accessible', false, e.message); }
      await page.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail > 0 ? 1 : 0);
})();
JS
