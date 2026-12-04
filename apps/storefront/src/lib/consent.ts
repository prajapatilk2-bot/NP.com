/**
 * Single switch for advertising pixels and for the X-Ad-Cookies header that lets the server forward events to Meta / TikTok / Google.
 * TODO(Phase 3 Step 10): drive this from the consent banner. Until then consent is granted (as it already is for analytics).
 */
export const hasAdConsent = (): boolean => true;
