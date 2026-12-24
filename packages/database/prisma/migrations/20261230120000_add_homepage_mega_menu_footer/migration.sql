-- Migration: Add isHomepage to CmsPage for homepage chooser (Phase 3b-2)
-- Also prepares NavigationMenu config for mega-menu and bottom bar (JSON fields, no schema change needed).

-- Add isHomepage flag to CmsPage so admins can designate which page renders as the homepage.
ALTER TABLE "CmsPage" ADD COLUMN "isHomepage" BOOLEAN NOT NULL DEFAULT FALSE;

-- Ensure only one homepage at a time (enforced in application logic via service).
CREATE INDEX IF NOT EXISTS "CmsPage_isHomepage_idx" ON "CmsPage"("isHomepage") WHERE "isHomepage" = true;

-- Rollback notes:
--   ALTER TABLE "CmsPage" DROP COLUMN "isHomepage";
--   DROP INDEX IF EXISTS "CmsPage_isHomepage_idx";
