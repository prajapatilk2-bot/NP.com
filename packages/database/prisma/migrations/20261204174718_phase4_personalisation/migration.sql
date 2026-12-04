-- CreateTable
CREATE TABLE "ProductRecommendationScore" (
    "id" TEXT NOT NULL,
    "sourceProductId" TEXT NOT NULL,
    "targetProductId" TEXT NOT NULL,
    "algorithm" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductRecommendationScore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecommendationClick" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "anonymousId" TEXT,
    "productId" TEXT NOT NULL,
    "algorithm" TEXT NOT NULL,
    "sourceContext" TEXT NOT NULL,
    "converted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecommendationClick_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductRecommendationScore_sourceProductId_algorithm_score_idx" ON "ProductRecommendationScore"("sourceProductId", "algorithm", "score");

-- CreateIndex
CREATE INDEX "ProductRecommendationScore_algorithm_score_idx" ON "ProductRecommendationScore"("algorithm", "score");

-- CreateIndex
CREATE INDEX "ProductRecommendationScore_computedAt_idx" ON "ProductRecommendationScore"("computedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProductRecommendationScore_sourceProductId_targetProductId__key" ON "ProductRecommendationScore"("sourceProductId", "targetProductId", "algorithm");

-- CreateIndex
CREATE INDEX "RecommendationClick_productId_algorithm_idx" ON "RecommendationClick"("productId", "algorithm");

-- CreateIndex
CREATE INDEX "RecommendationClick_createdAt_idx" ON "RecommendationClick"("createdAt");

-- CreateIndex
CREATE INDEX "RecommendationClick_customerId_converted_idx" ON "RecommendationClick"("customerId", "converted");

-- CreateIndex
CREATE INDEX "RecommendationClick_anonymousId_converted_idx" ON "RecommendationClick"("anonymousId", "converted");

-- AddForeignKey
ALTER TABLE "ProductRecommendationScore" ADD CONSTRAINT "ProductRecommendationScore_targetProductId_fkey" FOREIGN KEY ("targetProductId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
