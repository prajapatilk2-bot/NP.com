-- CreateEnum
CREATE TYPE "IntegrationEventStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'RETRYING', 'DEAD');

-- CreateTable
CREATE TABLE "IntegrationEventLog" (
    "id" TEXT NOT NULL,
    "platform" "AdPlatform" NOT NULL,
    "eventName" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "IntegrationEventStatus" NOT NULL DEFAULT 'PENDING',
    "errorMessage" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationEventLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IntegrationEventLog_platform_idx" ON "IntegrationEventLog"("platform");

-- CreateIndex
CREATE INDEX "IntegrationEventLog_status_idx" ON "IntegrationEventLog"("status");

-- CreateIndex
CREATE INDEX "IntegrationEventLog_eventId_idx" ON "IntegrationEventLog"("eventId");

-- CreateIndex
CREATE INDEX "IntegrationEventLog_createdAt_idx" ON "IntegrationEventLog"("createdAt");
