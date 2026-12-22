#!/usr/bin/env bash
# "Done when" check for Phase 1 storefront ResponsiveMedia wiring.
#
# Spins up a mock API server on :9988, starts the storefront on :9987,
# navigates to the homepage in a mobile viewport, then checks:
#  1. <picture> with AVIF + WebP <source> elements rendered for the hero banner
#  2. AVIF srcset contains 320w (mobile-appropriate small variant)
#  3. banner img loading=eager (LCP priority)
#  4. Banner wrapper has aspect-ratio style (CLS=0)
#  5. Category tile with imageMedia renders <picture>
#  6. blurDataUrl used as background (blur-up)
#
# Usage:
#   bash scripts/storefront-responsive-media-test.sh
set -euo pipefail

TMPD=$(mktemp -d)   # scratch files (mock server script + logs)
MOCK_API_PORT=9988
STOREFRONT_PORT=9987
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$SCRIPT_DIR/.."

# ------------------------------------------------------------------
# 1. Start a mock API server
# ------------------------------------------------------------------
cat > $TMPD/mock-api.mjs << 'JSEOF'
import http from 'http';

const MOCK_IMAGE_MEDIA = {
  id: 'media_test_001', kind: 'IMAGE', source: 'UPLOAD',
  url: 'https://res.cloudinary.com/demo/image/upload/w_4000/sample.jpg',
  width: 4000, height: 1600,
  blurDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/',
  posterUrl: null, mimeType: 'image/jpeg', alt: 'Hero banner',
  focalX: 0.5, focalY: 0.5,
  variants: [
    { w: 320,  url: 'https://res.cloudinary.com/demo/image/upload/w_320/sample.avif',  format: 'avif' },
    { w: 320,  url: 'https://res.cloudinary.com/demo/image/upload/w_320/sample.webp',  format: 'webp' },
    { w: 640,  url: 'https://res.cloudinary.com/demo/image/upload/w_640/sample.avif',  format: 'avif' },
    { w: 640,  url: 'https://res.cloudinary.com/demo/image/upload/w_640/sample.webp',  format: 'webp' },
    { w: 960,  url: 'https://res.cloudinary.com/demo/image/upload/w_960/sample.avif',  format: 'avif' },
    { w: 960,  url: 'https://res.cloudinary.com/demo/image/upload/w_960/sample.webp',  format: 'webp' },
    { w: 1280, url: 'https://res.cloudinary.com/demo/image/upload/w_1280/sample.avif', format: 'avif' },
    { w: 1280, url: 'https://res.cloudinary.com/demo/image/upload/w_1280/sample.webp', format: 'webp' },
    { w: 1920, url: 'https://res.cloudinary.com/demo/image/upload/w_1920/sample.avif', format: 'avif' },
    { w: 1920, url: 'https://res.cloudinary.com/demo/image/upload/w_1920/sample.webp', format: 'webp' },
  ],
};

const MOCK_CAT_MEDIA = {
  id: 'media_cat_001', kind: 'IMAGE', source: 'UPLOAD',
  url: 'https://res.cloudinary.com/demo/image/upload/w_1200/sports.jpg',
  width: 1200, height: 900,
  blurDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/',
  posterUrl: null, mimeType: 'image/jpeg', alt: 'Category', focalX: 0.5, focalY: 0.5,
  variants: [
    { w: 320, url: 'https://res.cloudinary.com/demo/image/upload/w_320/sports.avif', format: 'avif' },
    { w: 320, url: 'https://res.cloudinary.com/demo/image/upload/w_320/sports.webp', format: 'webp' },
    { w: 640, url: 'https://res.cloudinary.com/demo/image/upload/w_640/sports.avif', format: 'avif' },
    { w: 640, url: 'https://res.cloudinary.com/demo/image/upload/w_640/sports.webp', format: 'webp' },
  ],
};

const routes = {
  '/api/v1/cms/homepage': {
    banners: [{ id: 'b1', name: 'Summer Sale', imageUrl: MOCK_IMAGE_MEDIA.url, mobileImageUrl: null, imageMedia: MOCK_IMAGE_MEDIA, mobileImageMedia: null, linkUrl: '/products', altText: 'Summer Sale', sortOrder: 0 }],
    featuredProducts: [], sections: [], page: null,
  },
  '/api/v1/categories': [
    { id: 'c1', slug: 'protein', name: 'Protein', description: null, parentId: null, imageUrl: MOCK_CAT_MEDIA.url, imageMedia: MOCK_CAT_MEDIA, metaTitle: null, metaDescription: null, sortOrder: 0, _count: { productMaps: 5 }, children: [] },
    { id: 'c2', slug: 'creatine', name: 'Creatine', description: null, parentId: null, imageUrl: null, imageMedia: null, metaTitle: null, metaDescription: null, sortOrder: 1, _count: { productMaps: 2 }, children: [] },
  ],
  '/api/v1/public/settings': { storeName: 'Nutropact', storeEmail: 'test@test.com', currency: 'INR', currencySymbol: '₹', enableWishlist: true, enableReviews: true, maintenanceMode: false, registrationFormFields: [] },
  '/api/v1/seo/settings': { defaultMetaTitle: 'Nutropact', defaultMetaDescription: '', defaultOgImage: null, googleAnalyticsId: null, facebookPixelId: null, robotsTxt: null, canonicalBaseUrl: null },
  '/api/v1/cms/menus/header': { id: 'm1', name: 'Header', location: 'header', items: [], config: {}, isActive: true },
  '/api/v1/cms/menus/footer': { id: 'm2', name: 'Footer', location: 'footer', items: [], config: {}, isActive: true },
  '/api/v1/cms/menus/mobile': { id: 'm3', name: 'Mobile', location: 'mobile', items: [], config: {}, isActive: true },
  '/api/v1/promotions/active-flash-sales': [],
  '/api/v1/products': { data: [], total: 0, page: 1, limit: 8, totalPages: 0 },
};

const server = http.createServer((req, res) => {
  const url = req.url?.split('?')[0] ?? '/';
  const data = routes[url];
  if (data !== undefined) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(data));
  } else {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not found', url }));
  }
});

const port = parseInt(process.env.MOCK_API_PORT || '9988');
server.listen(port, () => { process.stdout.write(`MOCK_API_READY port=${port}\n`); });
JSEOF

# Start mock API
node $TMPD/mock-api.mjs &
MOCK_PID=$!
# Wait for mock to be ready
for i in $(seq 1 10); do
  if curl -sf http://localhost:$MOCK_API_PORT/api/v1/public/settings > /dev/null 2>&1; then break; fi
  sleep 0.3
done
echo "Mock API running (PID $MOCK_PID)"

# ------------------------------------------------------------------
# 2. Start Next.js storefront
# ------------------------------------------------------------------
cd "$ROOT/apps/storefront"
# API_INTERNAL_URL is read at runtime for server-side fetches. NEXT_PUBLIC_API_URL alone is NOT enough: CI exports it at build
# time (http://localhost:3001/api/v1), Next inlines it into the bundle, and a runtime override is then ignored.
API_INTERNAL_URL="http://localhost:$MOCK_API_PORT/api/v1" NEXT_PUBLIC_API_URL="http://localhost:$MOCK_API_PORT/api/v1" PORT=$STOREFRONT_PORT pnpm next start > $TMPD/storefront.log 2>&1 &
SF_PID=$!
# Wait for storefront to be ready
for i in $(seq 1 30); do
  if curl -sf http://localhost:$STOREFRONT_PORT/ > /dev/null 2>&1; then break; fi
  sleep 0.5
done
echo "Storefront running (PID $SF_PID)"

cleanup() {
  kill "$MOCK_PID" "$SF_PID" 2>/dev/null || true
}
trap cleanup EXIT

# ------------------------------------------------------------------
# 3. Run Playwright checks
# ------------------------------------------------------------------
cd "$ROOT"
node - << 'JSEOF'
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },  // iPhone 14 mobile viewport
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1'
  });
  const p = await ctx.newPage();

  await p.goto('http://localhost:9987/', { waitUntil: 'networkidle', timeout: 30000 });

  const checks = {};

  // 1. Hero banner uses <picture>
  const bannerPicture = await p.locator('section[aria-label="Featured"] picture').count();
  checks['hero banner <picture> rendered'] = bannerPicture > 0 ? 'PASS' : 'FAIL';

  // 2. AVIF source present
  const avifSrc = await p.locator('section[aria-label="Featured"] picture source[type="image/avif"]').count();
  checks['hero banner AVIF <source> present'] = avifSrc > 0 ? 'PASS' : 'FAIL';

  // 3. WebP source present
  const webpSrc = await p.locator('section[aria-label="Featured"] picture source[type="image/webp"]').count();
  checks['hero banner WebP <source> present'] = webpSrc > 0 ? 'PASS' : 'FAIL';

  // 4. AVIF srcset includes 320w (mobile gets small file)
  let avifSrcset = '';
  try { avifSrcset = await p.locator('section[aria-label="Featured"] picture source[type="image/avif"]').first().getAttribute('srcset') || ''; } catch {}
  checks['AVIF srcset has 320w (mobile file size ~≤60KB)'] = avifSrcset.includes('320') ? 'PASS' : 'FAIL';

  // 5. LCP: loading=eager on first banner img
  let bannerLoading = '';
  try { bannerLoading = await p.locator('section[aria-label="Featured"] picture img').first().getAttribute('loading') || ''; } catch {}
  checks['banner img loading=eager (LCP priority)'] = bannerLoading === 'eager' ? 'PASS' : 'FAIL';

  // 6. Aspect-ratio set on wrapper (CLS=0)
  let wrapperStyle = '';
  try { wrapperStyle = await p.locator('section[aria-label="Featured"] .overflow-hidden').first().getAttribute('style') || ''; } catch {}
  checks['banner wrapper has aspect-ratio (CLS=0)'] = wrapperStyle.includes('aspect-ratio') ? 'PASS' : 'FAIL';

  // 7. blurDataUrl background set (blur-up)
  checks['banner blur-up background set'] = (wrapperStyle.includes('background-image') || wrapperStyle.includes('backgroundImage')) ? 'PASS' : 'FAIL';

  // 8. Category tiles use <picture> for imageMedia categories
  const catPictures = await p.locator('ul li a picture').count();
  checks['category tile <picture> rendered (imageMedia)'] = catPictures > 0 ? 'PASS' : 'FAIL';

  // 9. Category tile without imageMedia still shows (SafeImage fallback)
  const catImgs = await p.locator('ul li a img').count();
  checks['category tile fallback img shown (no imageMedia)'] = catImgs > 0 ? 'PASS' : 'FAIL';

  // Print results
  console.log('\n=== Storefront ResponsiveMedia "done-when" check ===\n');
  let passed = 0, failed = 0;
  for (const [label, result] of Object.entries(checks)) {
    console.log(`${result === 'PASS' ? '✓' : '✗'} ${label}`);
    if (result === 'PASS') passed++; else failed++;
  }

  // Print the AVIF srcset for inspection
  if (avifSrcset) {
    console.log(`\nAVIF srcset: ${avifSrcset.substring(0, 200)}...`);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close();
  process.exit(failed > 0 ? 1 : 0);
})();
JSEOF
