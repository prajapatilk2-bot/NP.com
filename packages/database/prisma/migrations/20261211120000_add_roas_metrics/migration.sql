-- AlterTable
ALTER TABLE "AdCampaign" ADD COLUMN     "externalIds" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "DailyAdSpend" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "platform" "AdPlatform" NOT NULL,
    "campaignId" TEXT,
    "adSetId" TEXT,
    "spend" DECIMAL(14,4) NOT NULL,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "platformRaw" JSONB NOT NULL DEFAULT '{}',
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyAdSpend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingMetricSnapshot" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "platform" "AdPlatform",
    "campaignId" TEXT,
    "spend" DECIMAL(14,4) NOT NULL,
    "revenue" DECIMAL(14,4) NOT NULL,
    "grossProfit" DECIMAL(14,4) NOT NULL,
    "orders" INTEGER NOT NULL DEFAULT 0,
    "newCustomers" INTEGER NOT NULL DEFAULT 0,
    "roas" DECIMAL(10,4) NOT NULL,
    "roi" DECIMAL(10,4) NOT NULL,
    "cpa" DECIMAL(10,4) NOT NULL,
    "iroas" DECIMAL(10,4),
    "acos" DECIMAL(10,4) NOT NULL,
    "mer" DECIMAL(10,4),
    "poas" DECIMAL(10,4) NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketingMetricSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetricsAlertRule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "platform" "AdPlatform",
    "campaignId" TEXT,
    "condition" TEXT NOT NULL,
    "threshold" DECIMAL(10,4) NOT NULL,
    "windowDays" INTEGER NOT NULL DEFAULT 1,
    "channels" TEXT[],
    "recipients" TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastFiredAt" TIMESTAMP(3),
    "cooldownHours" INTEGER NOT NULL DEFAULT 24,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetricsAlertRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DailyAdSpend_date_idx" ON "DailyAdSpend"("date");

-- CreateIndex
CREATE INDEX "DailyAdSpend_platform_idx" ON "DailyAdSpend"("platform");

-- CreateIndex
CREATE INDEX "DailyAdSpend_campaignId_idx" ON "DailyAdSpend"("campaignId");

-- CreateIndex
CREATE INDEX "DailyAdSpend_syncedAt_idx" ON "DailyAdSpend"("syncedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DailyAdSpend_date_platform_campaignId_adSetId_key" ON "DailyAdSpend"("date", "platform", "campaignId", "adSetId");

-- CreateIndex
CREATE INDEX "MarketingMetricSnapshot_date_idx" ON "MarketingMetricSnapshot"("date");

-- CreateIndex
CREATE INDEX "MarketingMetricSnapshot_platform_idx" ON "MarketingMetricSnapshot"("platform");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingMetricSnapshot_date_platform_campaignId_key" ON "MarketingMetricSnapshot"("date", "platform", "campaignId");
