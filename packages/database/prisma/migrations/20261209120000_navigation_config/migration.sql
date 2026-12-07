-- Navigation builder: per-menu config (announcement bar, CTA, footer social/contact/bottom bar, mobile banner/quick links). Existing `items` JSON is untouched.
ALTER TABLE "NavigationMenu" ADD COLUMN IF NOT EXISTS "config" JSONB NOT NULL DEFAULT '{}';
