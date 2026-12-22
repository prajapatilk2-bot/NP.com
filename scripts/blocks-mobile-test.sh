#!/usr/bin/env bash
# Real-browser check that ALL 19 block types render correctly on a phone, plus art-direction, lightbox and video rules.
# Seeds one product section containing every block type (scripts/fixtures/all-blocks.json) through the real API, opens the
# signed draft-preview URL in headless Chromium at 390x844, asserts on the live DOM and writes screenshots.
#
# Needs: API on :3001 and storefront on :3000 (built or dev) against a migrated + seeded DB, psql, node + playwright (global).
#   SHOT_DIR=/some/dir bash scripts/blocks-mobile-test.sh      # screenshots land in $SHOT_DIR (default: a temp dir, printed)
API=${API:-http://localhost:3001/api/v1}; SF=${SF:-http://localhost:3000}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SHOT_DIR=${SHOT_DIR:-${LOG_DIR:-$(mktemp -d)}/mobile-shots}; mkdir -p "$SHOT_DIR"
H='Content-Type: application/json'; N=$(date +%s)
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
q() { psql "$DATABASE_URL" -tAc "$1"; }

TOKEN=$(curl -s -X POST "$API/admin/auth/login" -H "$H" -d '{"email":"admin@nutropact.com","password":"Admin@123456"}' | python3 -c "import sys,json;print(json.load(sys.stdin).get('accessToken',''))")
[ -z "$TOKEN" ] && { echo "FAIL  admin login"; exit 1; }
A="Authorization: Bearer $TOKEN"
PID=$(q "select id from \"Product\" where slug='nutropact-whey-protein-gold'")
[ -z "$PID" ] && { echo "FAIL  seed product missing"; exit 1; }

# Three distinct, loadable image URLs (same file, different query) so art direction is observable: ?d desktop, ?t tablet, ?m mobile.
MD="mb_d_$N"; MT="mb_t_$N"; MM="mb_m_$N"; MV="mb_v_$N"
for pair in "$MD:d" "$MT:t" "$MM:m"; do
  q "insert into \"Media\"(id,kind,source,url,width,height,alt) values ('${pair%%:*}','IMAGE','EXTERNAL','$SF/logo.png?${pair##*:}',400,400,'Logo ${pair##*:}')" >/dev/null
done
q "insert into \"Media\"(id,kind,source,url,\"posterUrl\",width,height,playback) values ('$MV','VIDEO','EXTERNAL','$SF/does-not-exist.mp4','$SF/logo.png?p',1280,720,'{\"autoplay\":true,\"loop\":true,\"muted\":true}')" >/dev/null

BLOCKS=$(sed -e "s/@IMG_D@/$MD/g" -e "s/@IMG_T@/$MT/g" -e "s/@IMG_M@/$MM/g" -e "s/@VID@/$MV/g" -e "s/@PRODUCT@/$PID/g" "$ROOT/scripts/fixtures/all-blocks.json")
R=$(curl -s -w '\n%{http_code}' -X POST "$API/admin/products/$PID/sections" -H "$H" -H "$A" -d "{\"title\":\"All blocks $N\",\"anchorSlug\":\"all-blocks-$N\",\"blocks\":$BLOCKS}")
CODE=$(tail -n1 <<<"$R"); SID=$(sed '$d' <<<"$R" | python3 -c "import sys,json;print(json.load(sys.stdin).get('id',''))" 2>/dev/null)
cleanup() { [ -n "$SID" ] && q "delete from \"ProductSection\" where id='$SID'" >/dev/null; q "delete from \"Media\" where id in ('$MD','$MT','$MM','$MV')" >/dev/null; }
trap cleanup EXIT
if [ "$CODE" != 201 ] || [ -z "$SID" ]; then echo "FAIL  create section with all 19 block types ($CODE) $(sed '$d' <<<"$R" | head -c 300)"; exit 1; fi
PT=$(curl -s "$API/admin/products/$PID/sections/$SID/preview-token" -H "$A" | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")

export SF SHOT_DIR PT SID PID NPLAT_ROOT="$ROOT"
export NODE_PATH="$(npm root -g 2>/dev/null):/usr/lib/node_modules${NODE_PATH:+:$NODE_PATH}"
node - <<'JS'
const { chromium } = require('playwright');
const { SF, SHOT_DIR, PT } = process.env;
const TYPES = ['heading','richText','image','video','bannerStrip','imageGrid','iconFeatures','twoColumn','nutritionTable','comparisonTable','stepsList','accordion','faqList','certificates','ctaButton','productCarousel','divider','spacer','html'];
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) { pass++; console.log(`PASS  ${name}`); } else { fail++; console.log(`FAIL  ${name} :: ${detail}`); } };

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1' });
  const page = await ctx.newPage();
  const pageErrors = []; const dialogs = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });

  const resp = await page.goto(`${SF}/preview/section/${encodeURIComponent(PT)}`, { waitUntil: 'load', timeout: 60000 });
  check('preview page responds 200', resp && resp.status() === 200, resp && resp.status());
  await page.waitForSelector('[data-block]', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(800);

  const present = await page.$$eval('[data-block]', (els) => els.map((e) => e.getAttribute('data-block')));
  check('all 19 block types are rendered (data-block markers)', TYPES.every((t) => present.includes(t)) && present.length === 19, `missing: ${TYPES.filter((t) => !present.includes(t)).join(',')} count=${present.length}`);

  // Geometry: nothing wider than the viewport, every block has height, page does not scroll sideways.
  const geo = await page.$$eval('[data-block]', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return { t: e.getAttribute('data-block'), w: r.width, h: r.height, right: r.right }; }));
  const vw = 390;
  check('no horizontal page scroll at 390px', await page.evaluate((w) => document.documentElement.scrollWidth <= w + 1, vw), await page.evaluate(() => document.documentElement.scrollWidth));
  const wide = geo.filter((g) => g.right > vw + 1);
  check('no block extends past the viewport', wide.length === 0, wide.map((g) => `${g.t}:${g.right}`).join(','));
  const flat = geo.filter((g) => g.h <= 0 || g.w <= 0);
  check('every block has a non-zero size', flat.length === 0, flat.map((g) => g.t).join(','));

  // Content per block type (not just "an element exists").
  const inBlock = (t, sel) => page.$$eval(`[data-block="${t}"] ${sel}`, (e) => e.length);
  const text = (t) => page.$eval(`[data-block="${t}"]`, (e) => e.textContent || '');
  check('heading shows its text', (await text('heading')).includes('All 19 block types'));
  check('richText renders the link and list', (await inBlock('richText', 'a[href="/products"]')) === 1 && (await inBlock('richText', 'li')) === 2);
  check('image renders through <picture> from the Media record', (await inBlock('image', 'picture img')) === 1);
  check('video block renders a <video> element with its poster', (await page.$eval('[data-block="video"] video', (v) => v.getAttribute('poster') || '').catch(() => '')).includes('logo.png'));
  check('bannerStrip has overlay text', (await text('bannerStrip')).includes('Banner overlay text'));
  check('imageGrid renders all 4 items', (await inBlock('imageGrid', 'img')) === 4);
  check('iconFeatures renders 4 titles', (await inBlock('iconFeatures', 'h3')) === 4);
  check('twoColumn shows its text and image', (await text('twoColumn')).includes('Two column') && (await inBlock('twoColumn', 'img')) === 1);
  check('nutritionTable has rows and disclaimer', (await inBlock('nutritionTable', 'tbody tr')) === 3 && (await text('nutritionTable')).includes('approximate'));
  check('comparisonTable has 4 columns + 2 rows', (await inBlock('comparisonTable', 'thead th')) === 5 && (await inBlock('comparisonTable', 'tbody tr')) === 2);
  check('stepsList renders 3 steps', (await inBlock('stepsList', 'li')) === 3);
  check('accordion renders 2 items, second open by default', (await inBlock('accordion', 'details')) === 2 && (await page.$$eval('[data-block="accordion"] details', (d) => d.map((x) => x.open))).join() === 'false,true');
  check('faqList renders 2 items', (await inBlock('faqList', 'details')) === 2);
  check('certificates renders 5 buttons', (await inBlock('certificates', 'button[aria-haspopup="dialog"]')) === 5);
  check('ctaButton links to /products', (await inBlock('ctaButton', 'a[href="/products"]')) === 1);
  check('productCarousel renders a real product card', (await inBlock('productCarousel', 'article')) === 1 && (await inBlock('productCarousel', 'a[href^="/products/"]')) >= 1);
  check('divider renders an <hr>', (await inBlock('divider', 'hr')) === 1);
  check('spacer has height', (geo.find((g) => g.t === 'spacer') || {}).h >= 32);
  check('html block renders its content', (await text('html')).includes('Custom HTML block'));

  // Images actually load.
  const broken = await page.$$eval('[data-block] img', (imgs) => imgs.filter((i) => i.complete && i.naturalWidth === 0 && i.currentSrc.includes('localhost')).map((i) => i.currentSrc));
  check('no broken images from the Media records', broken.length === 0, broken.join(','));

  // Art direction: phone gets the MOBILE asset, tablet the TABLET asset, desktop the DESKTOP asset (mobile -> tablet -> desktop).
  const strip = async () => page.$eval('[data-block="bannerStrip"] picture img', (i) => i.currentSrc);
  check('bannerStrip @390px uses the mobile image (?m)', (await strip()).endsWith('?m'), await strip());
  await page.setViewportSize({ width: 900, height: 900 }); await page.waitForTimeout(500);
  check('bannerStrip @900px uses the tablet image (?t)', (await strip()).endsWith('?t'), await strip());
  await page.setViewportSize({ width: 1280, height: 900 }); await page.waitForTimeout(500);
  check('bannerStrip @1280px uses the desktop image (?d)', (await strip()).endsWith('?d'), await strip());
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);

  // Certificates lightbox: open, keyboard navigation, Esc closes and focus returns to the thumbnail.
  const thumb = page.locator('[data-block="certificates"] button[aria-haspopup="dialog"]').first();
  await thumb.scrollIntoViewIfNeeded(); await thumb.click();
  check('certificates lightbox opens', await page.locator('[role="dialog"]').isVisible());
  check('lightbox shows the clicked certificate name', ((await page.locator('[role="dialog"]').getAttribute('aria-label')) || '') === 'ISO 9001');
  await page.screenshot({ path: `${SHOT_DIR}/certificates-lightbox-open.png` });
  await page.keyboard.press('ArrowRight');
  check('ArrowRight moves to the next certificate', ((await page.locator('[role="dialog"]').getAttribute('aria-label')) || '') === 'FSSAI');
  await page.keyboard.press('Escape');
  check('Escape closes the lightbox', (await page.locator('[role="dialog"]').count()) === 0);
  check('focus returns to the thumbnail', await thumb.evaluate((el) => el === document.activeElement));

  // Video rules: with reduced motion the poster stays and nothing autoplays.
  const vid = await page.$eval('[data-block="video"] video', (v) => ({ paused: v.paused, controls: v.controls, preload: v.preload }));
  check('video (autoplay on) preloads metadata only and is not playing before it is in view', vid.paused === true && vid.preload === 'metadata', JSON.stringify(vid));

  // Security: nothing executed, no uncaught errors.
  check('no dialogs (alert/confirm) were triggered', dialogs.length === 0, dialogs.join(','));
  check('no uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '));

  // Screenshots: whole section + one per block type (phone viewport, 2x).
  await page.screenshot({ path: `${SHOT_DIR}/all-blocks-mobile-full.png`, fullPage: true });
  for (const t of TYPES) {
    const el = page.locator(`[data-block="${t}"]`).first();
    await el.scrollIntoViewIfNeeded().catch(() => {});
    await el.screenshot({ path: `${SHOT_DIR}/block-${t}.png` }).catch(() => {});
  }

  // Reduced motion + Save-Data: a video that wants to autoplay must NOT, and must expose controls instead.
  const rm = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', isMobile: true });
  const rp = await rm.newPage();
  await rp.goto(`${SF}/preview/section/${encodeURIComponent(PT)}`, { waitUntil: 'load', timeout: 60000 });
  await rp.waitForSelector('[data-block="video"] video', { timeout: 20000 }).catch(() => {});
  await rp.waitForTimeout(600);
  const rv = await rp.$eval('[data-block="video"] video', (v) => ({ paused: v.paused, controls: v.controls, preload: v.preload })).catch(() => null);
  check('reduced-motion: video does not preload/autoplay and shows controls', !!rv && rv.paused === true && rv.controls === true && rv.preload === 'none', JSON.stringify(rv));

  await browser.close();
  console.log(`\nScreenshots: ${SHOT_DIR}`);
  console.log(`Passed: ${pass}  Failed: ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL  test crashed :: ' + e.message); process.exit(1); });
JS
