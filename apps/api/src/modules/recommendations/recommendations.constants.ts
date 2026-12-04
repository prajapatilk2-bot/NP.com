export const RECO_QUEUE = "reco-compute";
export const GLOBAL_SOURCE = "__global__";
export const ALGO = { CO_PURCHASE: "co_purchase", CO_VIEW: "co_view", SAME_CATEGORY: "same_category", TRENDING: "trending", PERSONAL: "personal" } as const;
export type Algo = (typeof ALGO)[keyof typeof ALGO];
export const STORED_ALGOS = [ALGO.CO_PURCHASE, ALGO.CO_VIEW, ALGO.SAME_CATEGORY, ALGO.TRENDING] as const;
export const CONTEXTS = ["pdp", "cart", "homepage", "post_purchase"] as const;

export const KEY_LAST_COMPUTED = "recommendations.last_computed_at";
export const SETTING_DEFAULTS = {
  "recommendations.show_on_pdp": true, "recommendations.show_on_cart": true, "recommendations.show_on_homepage": true,
  "recommendations.show_post_purchase": true, "recommendations.min_score_threshold": 0.1,
} as const;
export type RecoSettings = { -readonly [K in keyof typeof SETTING_DEFAULTS]: (typeof SETTING_DEFAULTS)[K] extends boolean ? boolean : number };

export const RESULT_LIMIT = 10;
export const CACHE_TTL_S = 600; // 10 minutes
export const PERSONAL_TTL_S = 1800; // 30 minutes
export const MIN_SHARED_ORDERS = 2;
export const MIN_SHARED_SESSIONS = 3;
export const PER_SOURCE_CAP = 20;
export const CONFIRMED_STATUSES = ["CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED"] as const;
