-- Migration: Add Membership System (Phase: membership-system)
-- Adds MembershipPlan, MembershipSubscription, MemberProductPrice models.
-- All tables are additive; safe on existing data.
--
-- Note: id columns use TEXT NOT NULL PRIMARY KEY without a default. Prisma generates
-- cuid() values in the application layer and sends them with INSERT statements.
-- All column names are QUOTED to preserve case (Prisma queries with camelCase).

-- ── MembershipPlan ──────────────────────────────────────────────────────────
CREATE TABLE "MembershipPlan" (
  "id"                 TEXT            NOT NULL PRIMARY KEY,
  "name"               TEXT            NOT NULL,
  "slug"               TEXT            NOT NULL UNIQUE,
  "price"              DECIMAL(12,2)   NOT NULL,
  "durationMonths"     INTEGER         NOT NULL DEFAULT 1,
  "isActive"           BOOLEAN         NOT NULL DEFAULT true,
  "brandingColor"      TEXT,
  "welcomeMessage"     TEXT,
  "benefits"           JSON            NOT NULL DEFAULT '[]',
  "customBenefitDescriptions" JSON      NOT NULL DEFAULT '{}',
  "createdAt"          TIMESTAMP       NOT NULL DEFAULT now(),
  "updatedAt"          TIMESTAMP       NOT NULL DEFAULT now()
);

CREATE INDEX "MembershipPlan_slug_idx" ON "MembershipPlan"("slug");
CREATE INDEX "MembershipPlan_isActive_idx" ON "MembershipPlan"("isActive");

-- ── MembershipSubscription ─────────────────────────────────────────────────
CREATE TABLE "MembershipSubscription" (
  "id"                 TEXT            NOT NULL PRIMARY KEY,
  "customerId"         TEXT            NOT NULL,
  "planId"             TEXT            NOT NULL,
  "startDate"          TIMESTAMP       NOT NULL DEFAULT now(),
  "endDate"            TIMESTAMP,
  "isActive"           BOOLEAN         NOT NULL DEFAULT true,
  "autoRenew"          BOOLEAN         NOT NULL DEFAULT false,
  "createdAt"          TIMESTAMP       NOT NULL DEFAULT now(),
  "updatedAt"          TIMESTAMP       NOT NULL DEFAULT now(),
  CONSTRAINT "MembershipSubscription_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE,
  CONSTRAINT "MembershipSubscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "MembershipPlan"("id") ON DELETE CASCADE
);

CREATE INDEX "MembershipSubscription_customerId_idx" ON "MembershipSubscription"("customerId");
CREATE INDEX "MembershipSubscription_planId_idx" ON "MembershipSubscription"("planId");
CREATE INDEX "MembershipSubscription_isActive_idx" ON "MembershipSubscription"("isActive");
CREATE INDEX "MembershipSubscription_endDate_idx" ON "MembershipSubscription"("endDate");

-- ── MemberProductPrice ──────────────────────────────────────────────────────
CREATE TABLE "MemberProductPrice" (
  "id"                         TEXT            NOT NULL PRIMARY KEY,
  "productId"                  TEXT            NOT NULL UNIQUE,
  "memberPrice"                DECIMAL(12,2),
  "isFreeForMembers"           BOOLEAN         NOT NULL DEFAULT false,
  "freeForMembersStartDate"    TIMESTAMP,
  "freeForMembersEndDate"      TIMESTAMP,
  "createdAt"                  TIMESTAMP       NOT NULL DEFAULT now(),
  "updatedAt"                  TIMESTAMP       NOT NULL DEFAULT now(),
  CONSTRAINT "MemberProductPrice_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE
);

CREATE INDEX "MemberProductPrice_productId_idx" ON "MemberProductPrice"("productId");
CREATE INDEX "MemberProductPrice_isFreeForMembers_idx" ON "MemberProductPrice"("isFreeForMembers");

-- ── Rollback ────────────────────────────────────────────────────────────────
-- DROP TABLE IF EXISTS "MemberProductPrice";
-- DROP TABLE IF EXISTS "MembershipSubscription";
-- DROP TABLE IF EXISTS "MembershipPlan";
