"use client";

/**
 * Third-party scripts (analytics / ads) load here, rendered after the main content inside <Suspense>,
 * so they can never block first paint. TODO: add GA4 / Meta Pixel here via next/script lazyOnload once IDs exist.
 * Razorpay is NOT loaded here — only on /checkout (see useRazorpay).
 */
export function ScriptsLoader() {
  return null;
}
