-- CreateLinkUsage: track where pages/products/categories/collections are linked
-- so deleting/unpublishing something in use shows a warning listing the places.

-- CreateEnum is not needed; we use plain strings for targetType/sourceType

CREATE TABLE "LinkUsage" (
    "id" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "sourceField" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LinkUsage_pkey" PRIMARY KEY ("id")
);

-- Index for looking up all places a given entity is linked
CREATE INDEX "LinkUsage_targetType_targetId_idx" ON "LinkUsage"("targetType", "targetId");
-- Index for looking up all links from a given source
CREATE INDEX "LinkUsage_sourceType_sourceId_idx" ON "LinkUsage"("sourceType", "sourceId");
