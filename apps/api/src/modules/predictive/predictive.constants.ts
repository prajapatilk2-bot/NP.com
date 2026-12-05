export const PREDICTIVE_QUEUE = "predictive-compute";
export const KEY_PREDICTIVE_LAST = "predictive.last_computed_at";
export const BATCH_SIZE = 100;
export const CONFIRMED_STATUSES = ["CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED"] as const;
export const RFM_SEGMENTS = ["Champions", "Loyal", "New", "Needs Attention", "At Risk", "Hibernating"] as const;
export type RfmSegment = (typeof RFM_SEGMENTS)[number];

/** The auto-managed smart segments, keyed by the RFM segment they mirror. */
export const SMART_SEGMENTS: { rfm: RfmSegment; name: string; description: string }[] = [
  { rfm: "Champions", name: "🏆 Champions", description: "Bought recently and often. Auto-managed: rebuilt nightly from RFM scores." },
  { rfm: "Loyal", name: "💙 Loyal Customers", description: "Regular repeat buyers. Auto-managed: rebuilt nightly from RFM scores." },
  { rfm: "New", name: "🆕 New Customers", description: "Recent buyers with few orders. Auto-managed: rebuilt nightly from RFM scores." },
  { rfm: "Needs Attention", name: "⚠️ Needs Attention", description: "Cooling off after a few orders. Auto-managed: rebuilt nightly from RFM scores." },
  { rfm: "At Risk", name: "🔥 At Risk", description: "Used to buy often but have gone quiet. Auto-managed: rebuilt nightly from RFM scores." },
  { rfm: "Hibernating", name: "😴 Hibernating", description: "Inactive for a long time or never ordered. Auto-managed: rebuilt nightly from RFM scores." },
];
