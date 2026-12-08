-- CreateEnum
CREATE TYPE "AuthBatchStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "AuthCodeStatus" AS ENUM ('UNVERIFIED', 'VERIFIED', 'FLAGGED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ScanResult" AS ENUM ('AUTHENTIC', 'ALREADY_VERIFIED', 'EXPIRED', 'INVALID', 'SUSPICIOUS');

-- CreateEnum
CREATE TYPE "BirthdayGiftStatus" AS ENUM ('PENDING_CONFIRMATION', 'CONFIRMED', 'SKIPPED', 'CANCELLED');

-- AlterTable
ALTER TABLE "Product" ADD COLUMN "isGiftProduct" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN "dateOfBirth" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "orderType" TEXT NOT NULL DEFAULT 'STANDARD';

-- CreateTable
CREATE TABLE "ProductAuthBatch" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "skuId" TEXT,
    "productionDate" TIMESTAMP(3) NOT NULL,
    "shelfLifeDays" INTEGER NOT NULL DEFAULT 730,
    "bufferDays" INTEGER NOT NULL DEFAULT 90,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "codeCount" INTEGER NOT NULL,
    "verifiedCount" INTEGER NOT NULL DEFAULT 0,
    "flaggedCount" INTEGER NOT NULL DEFAULT 0,
    "status" "AuthBatchStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductAuthBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductAuthCode" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "status" "AuthCodeStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "scanCount" INTEGER NOT NULL DEFAULT 0,
    "firstVerifiedAt" TIMESTAMP(3),
    "firstVerifiedIp" TEXT,
    "firstVerifiedCountry" TEXT,
    "firstVerifiedCity" TEXT,
    "lastScannedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductAuthCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthScanLog" (
    "id" TEXT NOT NULL,
    "codeId" TEXT NOT NULL,
    "ip" TEXT,
    "country" TEXT,
    "city" TEXT,
    "userAgent" TEXT,
    "result" "ScanResult" NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthScanLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BirthdayGiftConfig" (
    "id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "daysBeforeBirthday" INTEGER NOT NULL DEFAULT 7,
    "reminderHours" INTEGER NOT NULL DEFAULT 48,
    "skipAfterHours" INTEGER NOT NULL DEFAULT 72,
    "messageTemplate" TEXT NOT NULL DEFAULT '🎁 Hi {{name}}, your birthday is in {{days}} days! We have a special gift for you. Confirm your delivery address here: {{link}}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BirthdayGiftConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BirthdayBundleItem" (
    "id" TEXT NOT NULL,
    "configId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "BirthdayBundleItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BirthdayGiftOrder" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "birthdayYear" INTEGER NOT NULL,
    "status" "BirthdayGiftStatus" NOT NULL DEFAULT 'PENDING_CONFIRMATION',
    "confirmedAddress" JSONB,
    "messageSentAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),
    "tokenExpiresAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "skippedAt" TIMESTAMP(3),
    "orderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BirthdayGiftOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductAuthCode_codeHash_key" ON "ProductAuthCode"("codeHash");

-- CreateIndex
CREATE INDEX "ProductAuthBatch_status_idx" ON "ProductAuthBatch"("status");

-- CreateIndex
CREATE INDEX "ProductAuthBatch_expiresAt_idx" ON "ProductAuthBatch"("expiresAt");

-- CreateIndex
CREATE INDEX "ProductAuthCode_batchId_idx" ON "ProductAuthCode"("batchId");

-- CreateIndex
CREATE INDEX "ProductAuthCode_status_idx" ON "ProductAuthCode"("status");

-- CreateIndex
CREATE INDEX "AuthScanLog_codeId_idx" ON "AuthScanLog"("codeId");

-- CreateIndex
CREATE INDEX "AuthScanLog_scannedAt_idx" ON "AuthScanLog"("scannedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BirthdayBundleItem_configId_productId_key" ON "BirthdayBundleItem"("configId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "BirthdayGiftOrder_customerId_birthdayYear_key" ON "BirthdayGiftOrder"("customerId", "birthdayYear");

-- CreateIndex
CREATE INDEX "BirthdayGiftOrder_status_idx" ON "BirthdayGiftOrder"("status");

-- CreateIndex
CREATE INDEX "BirthdayGiftOrder_tokenExpiresAt_idx" ON "BirthdayGiftOrder"("tokenExpiresAt");

-- AddForeignKey
ALTER TABLE "ProductAuthCode" ADD CONSTRAINT "ProductAuthCode_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ProductAuthBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthScanLog" ADD CONSTRAINT "AuthScanLog_codeId_fkey" FOREIGN KEY ("codeId") REFERENCES "ProductAuthCode"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BirthdayBundleItem" ADD CONSTRAINT "BirthdayBundleItem_configId_fkey" FOREIGN KEY ("configId") REFERENCES "BirthdayGiftConfig"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BirthdayBundleItem" ADD CONSTRAINT "BirthdayBundleItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BirthdayGiftOrder" ADD CONSTRAINT "BirthdayGiftOrder_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
