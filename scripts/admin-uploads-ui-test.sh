#!/usr/bin/env bash
# Admin file-picker UI suite (Playwright, built admin on :3002, API on :3001). The Cloudinary endpoint is mocked in the browser for the
# success path; the 503 path uses the real API (CLOUDINARY_* unset). Covers testimonials (image ×4, video, avatar), blog and product forms.
AD=${AD:-http://localhost:3002}; PASS=0; FAIL=0
check() { if [ "$2" = 0 ]; then PASS=$((PASS+1)); echo "PASS  $1"; else FAIL=$((FAIL+1)); echo "FAIL  $1 :: $3"; fi; }
D=$(mktemp -d); trap 'rm -rf $D' EXIT
python3 - "$D" <<'P'
import sys,struct,zlib
d=sys.argv[1]; c=lambda t,b:struct.pack('>I',len(b))+t+b+struct.pack('>I',zlib.crc32(t+b))
open(d+'/a.png','wb').write(b'\x89PNG\r\n\x1a\n'+c(b'IHDR',struct.pack('>IIBBBBB',1,1,8,2,0,0,0))+c(b'IDAT',zlib.compress(b'\x00\xff\x00\x00'))+c(b'IEND',b''))
open(d+'/clip.mp4','wb').write(b'\x00\x00\x00\x18ftypmp42'+b'\x00'*64)
open(d+'/notes.txt','w').write('hello')
P
OUT=$(AD=$AD D=$D node - <<'JS' 2>&1
const { chromium } = require('playwright');
(async () => {
  const AD = process.env.AD, D = process.env.D, out = {};
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
  await p.goto(AD + '/login', { waitUntil: 'domcontentloaded' });
  await p.fill('input[name=email]', 'admin@nutropact.com'); await p.fill('input[name=password]', 'Admin@123456');
  await p.click('button[type=submit]'); await p.waitForURL(/dashboard/, { timeout: 20000 }).catch(() => {});

  // ── testimonials/new
  await p.goto(AD + '/testimonials/new', { waitUntil: 'domcontentloaded' });
  await p.getByLabel('Type').selectOption('IMAGE');
  const zones = () => p.getByRole('button', { name: /click to upload or drag and drop/ });
  out.zoneText = await p.locator('text=Click to upload').first().innerText().catch(() => '');
  out.hint = await p.locator('text=JPG, PNG, WebP').count();
  out.advancedCollapsed = await p.locator('details:not([open]) summary:text("Advanced: paste URL")').count();

  // 503 from the real API (unconfigured) → message shown, value kept
  let reqInfo = null;
  await p.locator('input[type=file]').first().setInputFiles(D + '/a.png');
  await p.waitForSelector('p[role=alert]', { timeout: 15000 }).catch(() => {});
  out.unconfiguredMsg = await p.locator('p[role=alert]').first().innerText().catch(() => '');

  // client-side type rejection
  await p.locator('input[type=file]').first().setInputFiles(D + '/notes.txt');
  await p.waitForTimeout(300);
  out.badTypeMsg = await p.locator('p[role=alert]').first().innerText().catch(() => '');

  // mocked success
  await p.route('**/admin/uploads/**', async (route) => {
    const r = route.request(); const u = new URL(r.url());
    reqInfo = { path: u.pathname, auth: (r.headers()['authorization'] || '').startsWith('Bearer '), ct: r.headers()['content-type'] || '', field: (r.postDataBuffer() || Buffer.alloc(0)).toString('latin1').includes('name="file"') };
    const folder = u.pathname.split('/').pop(); const isVid = /clip/.test((r.postDataBuffer() || Buffer.alloc(0)).toString('latin1'));
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ url: `https://res.cloudinary.com/demo/${isVid ? 'video' : 'image'}/upload/${folder}/${isVid ? 'clip.mp4' : 'x.png'}`, publicId: 'x', resourceType: isVid ? 'video' : 'image', bytes: 10 }) });
  });
  // Intercept Cloudinary image loads so preview <img> elements don't fire onError and disappear.
  const PNG1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVQI12NgAAIABQ' + 'AABjkB6BQAAAAASUVORK5CYII=', 'base64');
  await p.route('**/res.cloudinary.com/**', async (route) => { await route.fulfill({ status: 200, contentType: 'image/png', body: PNG1x1 }); });
  await p.locator('input[type=file]').first().setInputFiles(D + '/a.png');
  await p.waitForSelector('img[src*="res.cloudinary.com/demo/image/upload/testimonials/x.png"]', { timeout: 10000 }).catch(() => {});
  out.thumb = await p.locator('img[src*="res.cloudinary.com/demo/image/upload/testimonials/x.png"]').count();
  out.req = reqInfo;
  out.urlField = await p.getByLabel('Image 1 URL').inputValue().catch(() => 'n/a');
  out.errorCleared = await p.locator('p[role=alert]:has-text("not configured")').count();

  // up to 4 images
  for (let i = 0; i < 5; i++) { const add = p.getByRole('button', { name: 'Add image' }); if (await add.count()) await add.click(); }
  out.imageSlots = await p.locator('[role=button][aria-label^="Image "]').count();
  out.addGone = await p.getByRole('button', { name: 'Add image' }).count();

  // video
  await p.getByLabel('Type').selectOption('VIDEO');
  await p.locator('input[type=file][accept*="video/mp4"]').setInputFiles(D + '/clip.mp4');
  await p.waitForSelector('text=clip.mp4', { timeout: 10000 }).catch(() => {});
  out.videoName = await p.locator('text=clip.mp4').count();
  out.videoAccept = await p.locator('input[type=file]').first().getAttribute('accept');
  out.videoHint = await p.locator('text=MP4, WebM').count();

  // ── blog/new
  await p.goto(AD + '/blog/new', { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('text=Cover image', { timeout: 15000 }).catch(() => {});
  await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(1000);
  const files = p.locator('input[type=file]');
  out.blogInputs = await files.count();
  await files.first().setInputFiles(D + '/a.png');
  await p.waitForSelector('img[src*="/blog/x.png"]', { timeout: 10000 }).catch(() => {});
  out.blogCover = await p.locator('img[src*="/blog/x.png"]').count();
  await files.nth(1).setInputFiles(D + '/a.png');
  await p.waitForSelector('img[src*="/avatars/x.png"]', { timeout: 10000 }).catch(() => {});
  out.blogAvatar = await p.locator('img[src*="/avatars/x.png"]').count();

  // ── products/new  (MediaField uploads to /admin/media/upload, not /admin/uploads/)
  await p.route('**/admin/media/upload', async (route) => {
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({
      id: 'media1', kind: 'IMAGE', source: 'UPLOAD',
      url: 'https://res.cloudinary.com/demo/image/upload/media/images/x.png',
      mimeType: 'image/png', sizeBytes: 100, width: 1, height: 1
    }) });
  });
  await p.goto(AD + '/products/new', { waitUntil: 'domcontentloaded' });
  await p.getByRole('tab', { name: /Images/ }).click();
  await p.getByRole('button', { name: 'Add main image' }).click();
  out.mainLabel = await p.locator('text=Main image').count();
  await p.locator('input[type=file]').first().setInputFiles(D + '/a.png');
  await p.waitForSelector('img[src*="res.cloudinary.com"]', { timeout: 10000 }).catch(() => {});
  out.productThumb = await p.locator('img[src*="res.cloudinary.com"]').count();
  for (let i = 0; i < 6; i++) { const add = p.getByRole('button', { name: 'Add gallery image' }); if (await add.count()) await add.click(); }
  out.productSlots = await p.locator('input[type=file]').count();
  out.productMax = await p.locator('text=Maximum 5 images').count();
  console.log(JSON.stringify(out)); await b.close();
})().catch((e) => { console.log(JSON.stringify({ crash: String(e).slice(0, 300) })); process.exit(0); });
JS
)
J() { python3 -c "import sys,json
d=json.loads(sys.argv[1]); v=d
for k in sys.argv[2].split('.'):
  v=v.get(k) if isinstance(v,dict) else None
print('' if v is None else v)" "$OUT" "$1" 2>/dev/null; }
LAST=$(echo "$OUT" | tail -n1); OUT=$LAST
[ -z "$(J crash)" ]; check "page script ran without crashing" $? "$OUT"
[[ "$(J zoneText)" == *"Click to upload"* ]]; check "picker shows 'Click to upload'" $?
[ "$(J hint)" -ge 1 ] 2>/dev/null; check "accepted types hint (JPG, PNG, WebP) shown" $?
[ "$(J advancedCollapsed)" -ge 1 ] 2>/dev/null; check "'Advanced: paste URL' is collapsed by default" $?
[[ "$(J unconfiguredMsg)" == *"not configured"* ]]; check "API 503 → friendly message, no crash" $? "$(J unconfiguredMsg)"
[[ "$(J badTypeMsg)" == *"Only JPG, PNG or WebP"* ]]; check "client rejects non-image file" $? "$(J badTypeMsg)"
[ "$(J thumb)" -ge 1 ] 2>/dev/null; check "success → thumbnail of returned Cloudinary URL" $?
[ "$(J req.path)" = "/api/v1/admin/uploads/testimonials" ]; check "POSTs to /api/v1/admin/uploads/testimonials" $? "$(J req.path)"
[ "$(J req.auth)" = "True" ]; check "request carries the admin Bearer token" $?
[ "$(J req.field)" = "True" ]; check "multipart field is named 'file'" $?
[[ "$(J urlField)" == https://res.cloudinary.com/*testimonials/x.png ]]; check "returned URL stored in the form field (Advanced input)" $? "$(J urlField)"
[ "$(J errorCleared)" = 0 ]; check "error cleared after a successful upload" $?
[ "$(J imageSlots)" = 4 ]; check "testimonial images capped at 4" $? "$(J imageSlots)"
[ "$(J addGone)" = 0 ]; check "'Add image' hidden at the cap" $?
[ "$(J videoName)" -ge 1 ] 2>/dev/null; check "video upload shows filename" $?
[[ "$(J videoAccept)" == *video/mp4* && "$(J videoAccept)" == *video/webm* && "$(J videoAccept)" != *image* ]]; check "video picker accepts only mp4/webm" $? "$(J videoAccept)"
[ "$(J blogInputs)" -ge 2 ] 2>/dev/null; check "blog form has cover + avatar pickers" $?
[ "$(J blogCover)" -ge 1 ] 2>/dev/null; check "blog cover → blog/ folder URL" $?
[ "$(J blogAvatar)" -ge 1 ] 2>/dev/null; check "blog author avatar → avatars/ folder URL" $?
[ "$(J mainLabel)" -ge 1 ] 2>/dev/null; check "product form labels the first image 'Main image'" $?
[ "$(J productThumb)" -ge 1 ] 2>/dev/null; check "product image → MediaField preview shown" $?
[ "$(J productSlots)" = 5 ] && [ "$(J productMax)" -ge 1 ]; check "product images capped at 5 (1 main + 4 gallery)" $? "$(J productSlots)"
echo "Passed: $PASS  Failed: $FAIL"; [ "$FAIL" = 0 ]
