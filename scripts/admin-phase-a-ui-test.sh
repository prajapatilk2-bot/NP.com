#!/usr/bin/env bash
# Admin UI (real browser) for the Phase A leftovers: Library picker, alt text + focal-point picker, tablet banner image,
# media library edit modal, and Content Sections on a NEW product (kept across reloads, created with the product, retried on failure).
# Needs: admin on :3002, API on :3001, storefront on :3000 (serves logo.png used as the test image), psql, node + playwright.
AD=${AD:-http://localhost:3002}; SF=${SF:-http://localhost:3000}; API=${API:-http://localhost:3001/api/v1}
[ -z "$DATABASE_URL" ] && { echo "DATABASE_URL required"; exit 1; }
SHOT_DIR=${SHOT_DIR:-${LOG_DIR:-$(mktemp -d)}/admin-shots}; mkdir -p "$SHOT_DIR"
N=$(date +%s)
q() { psql "$DATABASE_URL" -tAc "$1"; }
M1="aui_1_$N"; M2="aui_2_$N"; WORD="uiAneedle$N"
IMG=${SF/localhost/127.0.0.1}   # the banner API validates URLs with IsUrl, which rejects "localhost" (no TLD)
q "insert into \"Media\"(id,kind,source,url,width,height,alt,\"uploadedBy\") values ('$M1','IMAGE','EXTERNAL','$IMG/logo.png?lib1-$N',400,400,'$WORD first','admin-ui-A')" >/dev/null
q "insert into \"Media\"(id,kind,source,url,width,height,alt,\"uploadedBy\") values ('$M2','IMAGE','EXTERNAL','$IMG/logo.png?lib2-$N',400,400,'other tablet pic $N','admin-ui-A')" >/dev/null
cleanup() {
  q "delete from \"Banner\" where name like 'AUI banner $N%'" >/dev/null 2>&1
  q "delete from \"Product\" where slug like 'aui-prod-%-$N'" >/dev/null 2>&1
  q "delete from \"Media\" where id in ('$M1','$M2')" >/dev/null 2>&1
}
trap cleanup EXIT
export AD SF API SHOT_DIR N M1 M2 WORD DATABASE_URL
export NODE_PATH="$(npm root -g 2>/dev/null):/usr/lib/node_modules${NODE_PATH:+:$NODE_PATH}"
node - <<'JS'
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const { AD, SF, SHOT_DIR, N, M1, M2, WORD, DATABASE_URL } = process.env;
const sql = (s) => execFileSync('psql', [DATABASE_URL, '-tAc', s], { encoding: 'utf8' }).trim();
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) { pass++; console.log(`PASS  ${name}`); } else { fail++; console.log(`FAIL  ${name} :: ${detail}`); } };

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1100 } });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(AD + '/login', { waitUntil: 'networkidle' });
  await p.fill('input[name=email]', 'admin@nutropact.com'); await p.fill('input[name=password]', 'Admin@123456');
  await p.click('button[type=submit]'); await p.waitForURL(/dashboard/, { timeout: 30000 }).catch(() => {});
  check('admin login', /dashboard/.test(p.url()), p.url());

  // ── Banner modal: three art-direction fields, each with Upload / Library / Link ───────────────────────────
  await p.goto(AD + '/cms/banners', { waitUntil: 'domcontentloaded' });
  await p.getByRole('button', { name: /Add Banner/ }).click();
  const dlg = p.getByRole('dialog');
  await dlg.waitFor({ timeout: 15000 });
  check('banner form shows Desktop, Tablet and Mobile image/video fields', (await dlg.getByText(/Desktop image or video/).count()) === 1 && (await dlg.getByText(/Tablet image or video/).count()) === 1 && (await dlg.getByText(/Mobile image or video/).count()) === 1);
  check('every media field has a Library tab', (await dlg.getByRole('tab', { name: /Library/ }).count()) === 3);
  await dlg.getByLabel('Name', { exact: true }).fill(`AUI banner ${N}`);

  // Library picker: search narrows to one item, picking it fills the field.
  await dlg.getByRole('tab', { name: /Library/ }).first().click();
  const lib = p.getByRole('dialog', { name: 'Choose from library' });
  await lib.waitFor({ timeout: 10000 });
  await lib.getByLabel('Search media').fill(WORD);
  await p.waitForTimeout(900);
  const thumbs = lib.locator('button[title]');
  check('library search by alt text shows exactly the matching item', (await thumbs.count()) === 1, `count=${await thumbs.count()}`);
  await p.screenshot({ path: `${SHOT_DIR}/admin-library-picker.png` });
  await thumbs.first().click();
  await lib.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  check('picking from the library shows the image preview in the field', (await dlg.locator(`img[src*="lib1-${N}"]`).count()) >= 1);

  // Alt text + focal point
  await dlg.getByRole('button', { name: /Alt text & focal point/ }).first().click();
  const slider = dlg.getByRole('slider', { name: /Focal point/ });
  await slider.waitFor({ timeout: 10000 });
  const box = await slider.boundingBox();
  await p.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.75);
  const label = await dlg.getByText(/\(\d+%, \d+%\)/).first().innerText();
  check('clicking the image sets the focal point readout (~25%, ~75%)', /\((2[0-9]|3[0-1])%, (7[0-9]|8[0-1])%\)/.test(label), label);
  await dlg.getByPlaceholder(/Describe the image/).fill(`UI alt ${N}`);
  await dlg.getByRole('button', { name: 'Save details' }).first().click();
  await dlg.getByText('Saved', { exact: true }).first().waitFor({ timeout: 10000 }).catch(() => {});
  const row = sql(`select alt||'|'||round("focalX"::numeric,2)||'|'||round("focalY"::numeric,2) from "Media" where id='${M1}'`);
  const [alt, fx, fy] = row.split('|');
  check('alt text and focal point were saved to the Media record', alt === `UI alt ${N}` && Math.abs(fx - 0.25) < 0.08 && Math.abs(fy - 0.75) < 0.08, row);
  await p.screenshot({ path: `${SHOT_DIR}/admin-banner-focal-picker.png` });

  // Tablet image from the library, then save the banner.
  await dlg.getByRole('tab', { name: /Library/ }).nth(1).click();
  const lib2 = p.getByRole('dialog', { name: 'Choose from library' });
  await lib2.waitFor({ timeout: 10000 });
  await lib2.getByLabel('Search media').fill(`other tablet pic ${N}`);
  await p.waitForTimeout(900);
  await lib2.locator('button[title]').first().click();
  await lib2.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  await dlg.getByRole('button', { name: 'Save banner' }).click();
  const closed = await dlg.waitFor({ state: 'detached', timeout: 20000 }).then(() => true).catch(() => false);
  if (!closed) {
    await p.screenshot({ path: `${SHOT_DIR}/admin-banner-save-failed.png` });
    const errs = await p.locator('[role=alert], [role=status], .text-error, ol li').allInnerTexts();
    console.log('info  banner dialog still open; messages: ' + JSON.stringify(errs).slice(0, 500));
  }
  const bn = sql(`select coalesce("imageMediaId",'-')||'|'||coalesce("tabletImageMediaId",'-')||'|'||coalesce("mobileImageMediaId",'-') from "Banner" where name='AUI banner ${N}'`);
  check('banner saved with desktop + tablet media links (mobile empty)', bn === `${M1}|${M2}|-`, bn);

  // ── Media library page: search + edit modal ───────────────────────────────────────────────────────────────
  await p.goto(AD + '/media', { waitUntil: 'domcontentloaded' });
  await p.getByLabel('Search media').fill(`UI alt ${N}`);   // alt text was renamed by the focal-point step above
  await p.locator(`img[src*="lib1-${N}"]`).first().waitFor({ timeout: 20000 }).catch(() => {});
  await p.waitForFunction((n) => document.querySelectorAll(`img[src*="lib2-${n}"]`).length === 0, N, { timeout: 15000 }).catch(() => {});
  await p.locator(`img[src*="lib1-${N}"]`).first().waitFor({ timeout: 20000 }).catch(() => {});   // the list shows a spinner while it reloads
  const c1 = await p.locator(`img[src*="lib1-${N}"]`).count(); const c2 = await p.locator(`img[src*="lib2-${N}"]`).count();
  check('media library page search finds only the matching item', c1 === 1 && c2 === 0, `lib1=${c1} lib2=${c2}`);
  await p.locator('button[title^="Edit alt text"]').first().click({ force: true });
  const md = p.getByRole('dialog', { name: 'Media details' });
  await md.waitFor({ timeout: 10000 });
  const modalAlt = await md.getByPlaceholder(/Describe the image/).inputValue().catch((e) => 'ERR ' + e.message.slice(0, 80));
  const modalSliders = await md.getByRole('slider', { name: /Focal point/ }).count();
  check('edit modal exposes alt text and the focal-point picker', modalAlt === `UI alt ${N}` && modalSliders === 1, `alt=${modalAlt} sliders=${modalSliders}`);
  await p.keyboard.press('Escape');

  // ── New product: Content Sections ─────────────────────────────────────────────────────────────────────────
  await p.goto(AD + '/products/new', { waitUntil: 'domcontentloaded' });
  const slug1 = `aui-prod-a-${N}`;
  await p.evaluate(() => window.sessionStorage.clear());
  await p.getByRole('tab', { name: /Content Sections/ }).click();
  check('Content Sections tab is available on a new product', (await p.getByText(/This product isn’t saved yet/).count()) === 1);
  await p.getByRole('button', { name: 'Add', exact: true }).click();
  await p.getByLabel('Section title').fill(`Pending A ${N}`);
  await p.getByRole('button', { name: 'Add section' }).click();
  check('section is listed and selected for editing', (await p.getByRole('button', { name: `Pending A ${N}` }).count()) >= 1);
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.getByRole('tab', { name: /Content Sections/ }).click();
  check('the pending section survives a page reload', (await p.getByRole('button', { name: `Pending A ${N}` }).count()) >= 1);
  await p.screenshot({ path: `${SHOT_DIR}/admin-new-product-sections.png` });

  const fillProduct = async (slug, sku) => {
    await p.getByRole('tab', { name: /Basic Info/ }).click();
    await p.getByLabel('Name', { exact: true }).first().fill(`AUI product ${slug}`);
    await p.getByLabel('Slug').fill(slug);
    await p.getByRole('tab', { name: /Variants/ }).click();
    await p.getByLabel('Name', { exact: true }).last().fill('Default');
    await p.getByLabel('SKU').first().fill(sku);
    await p.getByLabel('Price (₹)').first().fill('499');
  };
  await fillProduct(slug1, `AUI-A-${N}`);
  await p.getByRole('button', { name: 'Create product' }).click();
  await p.waitForURL(/\/products\/[^/]+\/edit/, { timeout: 30000 }).catch(() => {});
  const pid1 = (p.url().match(/products\/([^/]+)\/edit/) || [])[1];
  check('product created and redirected to its edit page', !!pid1, p.url());
  const created = sql(`select count(*) from "ProductSection" where "productId"='${pid1}' and title='Pending A ${N}'`);
  check('the section typed before the product existed was created with it', created === '1', created);
  check('pending storage was cleared after a fully successful save', await p.evaluate(() => Object.keys(window.sessionStorage).filter((k) => k.startsWith('np-pending-sections')).length === 0));

  // Failure path: sections endpoint fails once -> product still created, nothing lost, retry works.
  await p.goto(AD + '/products/new', { waitUntil: 'domcontentloaded' });
  await p.getByRole('tab', { name: /Content Sections/ }).click();
  await p.getByRole('button', { name: 'Add', exact: true }).click();
  await p.getByLabel('Section title').fill(`Pending B ${N}`);
  await p.getByRole('button', { name: 'Add section' }).click();
  const slug2 = `aui-prod-b-${N}`;
  await fillProduct(slug2, `AUI-B-${N}`);
  let block = true;
  await p.route(/\/admin\/products\/[^/]+\/sections$/, async (route) => {
    if (block && route.request().method() === 'POST') await route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' });
    else await route.continue();
  });
  await p.getByRole('button', { name: 'Create product' }).click();
  await p.waitForURL(/\/products\/[^/]+\/edit/, { timeout: 30000 }).catch(() => {});
  const pid2 = (p.url().match(/products\/([^/]+)\/edit/) || [])[1];
  check('product is still created when its sections fail to save', !!pid2 && sql(`select count(*) from "Product" where id='${pid2}'`) === '1', p.url());
  check('no section was written while the endpoint was failing', sql(`select count(*) from "ProductSection" where "productId"='${pid2}'`) === '0');
  await p.getByRole('tab', { name: /Content Sections/ }).click();
  const banner = p.getByRole('alert').filter({ hasText: /did not save/ });
  await banner.waitFor({ timeout: 10000 }).catch(() => {});
  check('edit page offers to retry the section that failed (nothing lost)', (await banner.count()) === 1 && (await banner.innerText()).includes(`Pending B ${N}`), await banner.innerText().catch(() => 'no banner'));
  await p.screenshot({ path: `${SHOT_DIR}/admin-stranded-sections-retry.png` });
  block = false;
  await banner.getByRole('button', { name: 'Retry' }).click();
  await p.waitForTimeout(1800);
  check('Retry creates the section', sql(`select count(*) from "ProductSection" where "productId"='${pid2}' and title='Pending B ${N}'`) === '1');

  // ── Copy sections from another product (UI) ───────────────────────────────────────────────────────────────
  await p.unroute(/\/admin\/products\/[^/]+\/sections$/);
  await p.goto(AD + `/products/${pid1}/edit`, { waitUntil: 'domcontentloaded' });
  await p.getByRole('tab', { name: /Content Sections/ }).click();
  await p.getByRole('button', { name: 'Copy sections from another product' }).click();
  const cd = p.getByRole('dialog', { name: /Copy sections/ });
  await cd.getByLabel('Search products').fill(`AUI product ${slug2}`);
  await cd.getByRole('button', { name: new RegExp(`AUI product ${slug2}`) }).first().click({ timeout: 15000 });
  await cd.getByText(`Pending B ${N}`).waitFor({ timeout: 10000 });
  await cd.getByRole('button', { name: /^Copy 1 section/ }).click();
  await p.waitForTimeout(1500);
  check('copy-from-product UI copies the chosen section', sql(`select count(*) from "ProductSection" where "productId"='${pid1}' and title='Pending B ${N}'`) === '1');

  check('no uncaught page errors in the admin app', errors.length === 0, errors.join(' | ').slice(0, 300));
  await browser.close();
  console.log(`\nScreenshots: ${SHOT_DIR}`);
  console.log(`Passed: ${pass}  Failed: ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL  admin UI test crashed :: ' + e.message); process.exit(1); });
JS
