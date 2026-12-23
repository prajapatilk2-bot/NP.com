#!/usr/bin/env bash
# Real-browser check for CMS pages (Phase 3a).
# Builds a page from blocks via the real API, publishes it, opens /p/<slug> on desktop (1280) and mobile (390),
# asserts content renders and there is no horizontal scroll, and writes screenshots.
#
# Needs: API on :3001 and storefront on :3000 (built) against a migrated + seeded DB, psql, node + playwright (global).
set -uo pipefail
API=${API:-http://localhost:3001/api/v1}; SF=${SF:-http://localhost:3000}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SHOT_DIR=${SHOT_DIR:-${LOG_DIR:-$(mktemp -d)}/cms-pages-shots}; mkdir -p "$SHOT_DIR"
H='Content-Type: application/json'; N=$(date +%s)
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }

# ── auth + create + publish page ──────────────────────────────────
TOKEN=$(curl -s -X POST "$API/admin/auth/login" -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}' | python3 -c "import sys,json;print(json.load(sys.stdin).get('accessToken',''))")
[ -n "$TOKEN" ] || { echo "FAIL  admin login"; exit 1; }
A="Authorization: Bearer $TOKEN"
SLUG="cms-page-ui-$N"
BODY_FILE=$(mktemp)
cat > "$BODY_FILE" <<BODY_JSON
{"slug":"$SLUG","title":"Black Friday $N","status":"PUBLISHED","blocks":[{"id":"b1","type":"heroBanner","props":{"heading":"Black Friday","subheading":"Up to 50% off on whey protein","ctaText":"Shop now","linkUrl":"/shop","align":"center","height":"auto"}},{"id":"b2","type":"richText","props":{"html":"<p>Stock up on premium sports nutrition this Black Friday.</p>"}},{"id":"b3","type":"accordion","props":{"items":[{"question":"Is the protein lab-tested?","answer":"Yes, every batch is tested for purity and potency.","isOpenByDefault":false},{"question":"Do you deliver across India?","answer":"Yes, we ship nationwide with fast delivery.","isOpenByDefault":false}]}},{"id":"b4","type":"ctaButton","props":{"text":"Shop Black Friday","linkUrl":"/shop","variant":"primary","align":"center"}}]}
BODY_JSON
R=$(curl -s -w '\n%{http_code}' -X POST "$API/admin/cms/pages" -H "$H" -H "$A" --data-binary @"$BODY_FILE")
rm -f "$BODY_FILE"
CODE=$(tail -n1 <<<"$R"); PID=$(sed '$d' <<<"$R" | python3 -c "import sys,json;print(json.load(sys.stdin).get('id',''))" 2>/dev/null)
cleanup() { q "delete from \"CmsPageRevision\" where pageId='$PID'" >/dev/null 2>&1; q "delete from \"CmsPage\" where id='$PID'" >/dev/null 2>&1; }
trap cleanup EXIT
if [ "$CODE" != 201 ] || [ -z "$PID" ]; then echo "FAIL  create page ($CODE) $(sed '$d' <<<"$R" | head -c 200)"; exit 1; fi
echo "PASS  create + publish page ($SLUG)"

export SF SHOT_DIR SLUG
export NODE_PATH="$(npm root -g 2>/dev/null):/usr/lib/node_modules${NODE_PATH:+:$NODE_PATH}"
node - <<'JSEOF'
const { chromium } = require('playwright');
const { SF, SHOT_DIR, SLUG } = process.env;
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass += 1; console.log('PASS  ' + name); }
  else { fail += 1; console.log('FAIL  ' + name + ' :: ' + detail); }
}
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  for (const cfg of [
    { label: 'desktop', width: 1280, height: 900 },
    { label: 'mobile', width: 390, height: 844, isMobile: true },
  ]) {
    const ctxOpts = { viewport: { width: cfg.width, height: cfg.height }, deviceScaleFactor: 2 };
    if (cfg.isMobile) {
      ctxOpts.isMobile = true;
      ctxOpts.hasTouch = true;
      ctxOpts.userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1';
    }
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    const resp = await page.goto(SF + '/p/' + SLUG, { waitUntil: 'load', timeout: 60000 });
    check(cfg.label + ': page loads (200)', resp && resp.status() === 200, String(resp && resp.status()));
    await page.waitForTimeout(1000);
    const h1 = await page.locator('h1').first().textContent().catch(() => '');
    check(cfg.label + ': heading renders', h1.includes('Black Friday'), h1);
    const prose = await page.locator('.prose').first().textContent().catch(() => '');
    check(cfg.label + ': rich text renders', prose.includes('Stock up on premium sports nutrition'), prose);
    const cta = await page.locator('a:has-text("Shop Black Friday")').count();
    check(cfg.label + ': CTA button renders', cta >= 1, String(cta));
    const faq = await page.locator('details').count();
    check(cfg.label + ': FAQ accordion present', faq >= 2, String(faq));
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    check(cfg.label + ': no horizontal scroll (' + cfg.width + 'px)', scrollWidth <= cfg.width + 2, String(scrollWidth));
    await page.screenshot({ path: SHOT_DIR + '/page-' + cfg.label + '.png', fullPage: true });
    await ctx.close();
  }
  await browser.close();
  console.log('\nScreenshots: ' + SHOT_DIR);
  console.log('Passed: ' + pass + '  Failed: ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL  test crashed :: ' + e.message); process.exit(1); });
JSEOF
