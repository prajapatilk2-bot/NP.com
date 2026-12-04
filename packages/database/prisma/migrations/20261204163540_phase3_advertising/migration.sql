-- CreateEnum
CREATE TYPE "CreativeType" AS ENUM ('IMAGE', 'VIDEO', 'CAROUSEL');

-- CreateEnum
CREATE TYPE "CreativeStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CampaignObjective" AS ENUM ('AWARENESS', 'TRAFFIC', 'CONVERSIONS', 'RETARGETING', 'ABANDONED_CART', 'PRODUCT_INTEREST', 'REPEAT_PURCHASE', 'WIN_BACK');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AdPlatform" AS ENUM ('META', 'GOOGLE', 'TIKTOK', 'WHATSAPP', 'EMAIL', 'SMS', 'INTERNAL');

-- CreateEnum
CREATE TYPE "AttributionModel" AS ENUM ('LAST_CLICK', 'FIRST_CLICK', 'LINEAR', 'VIEW_THROUGH');

-- CreateTable
CREATE TABLE "AdCreative" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "CreativeType" NOT NULL,
    "status" "CreativeStatus" NOT NULL DEFAULT 'DRAFT',
    "headline" TEXT,
    "body" TEXT,
    "cta" TEXT,
    "imageUrl" TEXT,
    "videoUrl" TEXT,
    "thumbnailUrl" TEXT,
    "productId" TEXT,
    "categoryId" TEXT,
    "targetAudienceDescription" TEXT,
    "offerId" TEXT,
    "landingPageUrl" TEXT,
    "platforms" "AdPlatform"[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER NOT NULL DEFAULT 50,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "conversions" INTEGER NOT NULL DEFAULT 0,
    "revenue" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "spend" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdCreative_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdCampaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "objective" "CampaignObjective" NOT NULL,
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "segmentId" TEXT,
    "audienceRules" JSONB NOT NULL DEFAULT '{}',
    "dailyBudget" DECIMAL(12,2),
    "totalBudget" DECIMAL(12,2),
    "spend" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "platforms" "AdPlatform"[],
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "maxImpressionsPerUser" INTEGER NOT NULL DEFAULT 10,
    "frequencyWindowDays" INTEGER NOT NULL DEFAULT 7,
    "attributionModel" "AttributionModel" NOT NULL DEFAULT 'LAST_CLICK',
    "attributionWindowDays" INTEGER NOT NULL DEFAULT 7,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "conversions" INTEGER NOT NULL DEFAULT 0,
    "revenue" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "metaCampaignId" TEXT,
    "googleCampaignId" TEXT,
    "tiktokCampaignId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdCampaignCreative" (
    "campaignId" TEXT NOT NULL,
    "creativeId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AdCampaignCreative_pkey" PRIMARY KEY ("campaignId","creativeId")
);

-- CreateTable
CREATE TABLE "CampaignImpressionLog" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "creativeId" TEXT,
    "anonymousId" TEXT,
    "customerId" TEXT,
    "platform" "AdPlatform" NOT NULL,
    "platformImpressionId" TEXT,
    "impressedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignImpressionLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversionAttribution" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "campaignId" TEXT,
    "creativeId" TEXT,
    "customerId" TEXT,
    "anonymousId" TEXT,
    "platform" "AdPlatform",
    "attributionModel" "AttributionModel" NOT NULL,
    "orderRevenue" DECIMAL(12,2) NOT NULL,
    "clickedAt" TIMESTAMP(3),
    "impressedAt" TIMESTAMP(3),
    "convertedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConversionAttribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignExclusion" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "customerId" TEXT,
    "anonymousId" TEXT,
    "reason" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignExclusion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AudienceSyncLog" (
    "id" TEXT NOT NULL,
    "segmentId" TEXT NOT NULL,
    "platform" "AdPlatform" NOT NULL,
    "status" TEXT NOT NULL,
    "memberCount" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "AudienceSyncLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdCreative_status_idx" ON "AdCreative"("status");

-- CreateIndex
CREATE INDEX "AdCreative_isActive_idx" ON "AdCreative"("isActive");

-- CreateIndex
CREATE INDEX "AdCreative_productId_idx" ON "AdCreative"("productId");

-- CreateIndex
CREATE INDEX "AdCreative_platforms_idx" ON "AdCreative"("platforms");

-- CreateIndex
CREATE INDEX "AdCampaign_status_idx" ON "AdCampaign"("status");

-- CreateIndex
CREATE INDEX "AdCampaign_objective_idx" ON "AdCampaign"("objective");

-- CreateIndex
CREATE INDEX "AdCampaign_segmentId_idx" ON "AdCampaign"("segmentId");

-- CreateIndex
CREATE INDEX "AdCampaign_startsAt_endsAt_idx" ON "AdCampaign"("startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "AdCampaignCreative_campaignId_idx" ON "AdCampaignCreative"("campaignId");

-- CreateIndex
CREATE INDEX "AdCampaignCreative_creativeId_idx" ON "AdCampaignCreative"("creativeId");

-- CreateIndex
CREATE INDEX "CampaignImpressionLog_campaignId_idx" ON "CampaignImpressionLog"("campaignId");

-- CreateIndex
CREATE INDEX "CampaignImpressionLog_anonymousId_idx" ON "CampaignImpressionLog"("anonymousId");

-- CreateIndex
CREATE INDEX "CampaignImpressionLog_customerId_idx" ON "CampaignImpressionLog"("customerId");

-- CreateIndex
CREATE INDEX "CampaignImpressionLog_impressedAt_idx" ON "CampaignImpressionLog"("impressedAt");

-- CreateIndex
CREATE INDEX "CampaignImpressionLog_platform_idx" ON "CampaignImpressionLog"("platform");

-- CreateIndex
CREATE UNIQUE INDEX "ConversionAttribution_orderId_key" ON "ConversionAttribution"("orderId");

-- CreateIndex
CREATE INDEX "ConversionAttribution_campaignId_idx" ON "ConversionAttribution"("campaignId");

-- CreateIndex
CREATE INDEX "ConversionAttribution_customerId_idx" ON "ConversionAttribution"("customerId");

-- CreateIndex
CREATE INDEX "ConversionAttribution_convertedAt_idx" ON "ConversionAttribution"("convertedAt");

-- CreateIndex
CREATE INDEX "ConversionAttribution_platform_idx" ON "ConversionAttribution"("platform");

-- CreateIndex
CREATE INDEX "CampaignExclusion_campaignId_idx" ON "CampaignExclusion"("campaignId");

-- CreateIndex
CREATE INDEX "CampaignExclusion_customerId_idx" ON "CampaignExclusion"("customerId");

-- CreateIndex
CREATE INDEX "CampaignExclusion_anonymousId_idx" ON "CampaignExclusion"("anonymousId");

-- CreateIndex
CREATE INDEX "AudienceSyncLog_segmentId_idx" ON "AudienceSyncLog"("segmentId");

-- CreateIndex
CREATE INDEX "AudienceSyncLog_platform_idx" ON "AudienceSyncLog"("platform");

-- CreateIndex
CREATE INDEX "AudienceSyncLog_startedAt_idx" ON "AudienceSyncLog"("startedAt");

-- AddForeignKey
ALTER TABLE "AdCreative" ADD CONSTRAINT "AdCreative_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdCampaign" ADD CONSTRAINT "AdCampaign_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "CustomerSegment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdCampaignCreative" ADD CONSTRAINT "AdCampaignCreative_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdCampaignCreative" ADD CONSTRAINT "AdCampaignCreative_creativeId_fkey" FOREIGN KEY ("creativeId") REFERENCES "AdCreative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignImpressionLog" ADD CONSTRAINT "CampaignImpressionLog_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignImpressionLog" ADD CONSTRAINT "CampaignImpressionLog_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversionAttribution" ADD CONSTRAINT "ConversionAttribution_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AdCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversionAttribution" ADD CONSTRAINT "ConversionAttribution_creativeId_fkey" FOREIGN KEY ("creativeId") REFERENCES "AdCreative"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversionAttribution" ADD CONSTRAINT "ConversionAttribution_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignExclusion" ADD CONSTRAINT "CampaignExclusion_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignExclusion" ADD CONSTRAINT "CampaignExclusion_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AudienceSyncLog" ADD CONSTRAINT "AudienceSyncLog_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "CustomerSegment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
