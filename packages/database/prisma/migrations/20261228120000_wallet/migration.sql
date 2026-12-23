-- Phase 6: NutroPact Cash (wallet). New tables only, plus three Order columns and two Customer columns, all with defaults:
-- existing rows and existing behaviour are unchanged. The wallet stays OFF (PaymentMethodConfig WALLET.isEnabled = false, as Phase 5 left it).
-- Money is integer paise.

-- CreateEnum
CREATE TYPE "WalletStatus" AS ENUM ('ACTIVE', 'FROZEN');

-- CreateEnum
CREATE TYPE "WalletBucket" AS ENUM ('CASH', 'PROMO');

-- CreateEnum
CREATE TYPE "WalletTransactionType" AS ENUM ('CREDIT_TOPUP', 'CREDIT_REFUND', 'CREDIT_CASHBACK', 'CREDIT_REFERRAL', 'CREDIT_BIRTHDAY', 'CREDIT_ADMIN', 'DEBIT_ORDER', 'DEBIT_EXPIRY', 'DEBIT_ADMIN', 'DEBIT_REVERSAL');

-- CreateEnum
CREATE TYPE "WalletTopupStatus" AS ENUM ('PENDING', 'PAID', 'FAILED');

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "referralCode" TEXT,
ADD COLUMN     "referredById" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "walletCashPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "walletPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "walletPromoPaise" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Wallet" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "cashBalancePaise" INTEGER NOT NULL DEFAULT 0,
    "promoBalancePaise" INTEGER NOT NULL DEFAULT 0,
    "status" "WalletStatus" NOT NULL DEFAULT 'ACTIVE',
    "frozenReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Wallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletTransaction" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "type" "WalletTransactionType" NOT NULL,
    "bucket" "WalletBucket" NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "balanceAfterPaise" INTEGER NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "remainingForExpiryPaise" INTEGER,
    "expiryNotifiedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdBy" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletTopup" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "bonusPaise" INTEGER NOT NULL DEFAULT 0,
    "status" "WalletTopupStatus" NOT NULL DEFAULT 'PENDING',
    "provider" "PaymentProvider",
    "providerOrderId" TEXT,
    "providerPaymentId" TEXT,
    "failureReason" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalletTopup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Wallet_customerId_key" ON "Wallet"("customerId");

-- CreateIndex
CREATE INDEX "Wallet_status_idx" ON "Wallet"("status");

-- CreateIndex
CREATE UNIQUE INDEX "WalletTransaction_idempotencyKey_key" ON "WalletTransaction"("idempotencyKey");

-- CreateIndex
CREATE INDEX "WalletTransaction_walletId_createdAt_idx" ON "WalletTransaction"("walletId", "createdAt");

-- CreateIndex
CREATE INDEX "WalletTransaction_referenceType_referenceId_idx" ON "WalletTransaction"("referenceType", "referenceId");

-- CreateIndex
CREATE INDEX "WalletTransaction_type_createdAt_idx" ON "WalletTransaction"("type", "createdAt");

-- CreateIndex
CREATE INDEX "WalletTransaction_expiresAt_idx" ON "WalletTransaction"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "WalletTopup_providerOrderId_key" ON "WalletTopup"("providerOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletTopup_providerPaymentId_key" ON "WalletTopup"("providerPaymentId");

-- CreateIndex
CREATE INDEX "WalletTopup_customerId_createdAt_idx" ON "WalletTopup"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "WalletTopup_status_idx" ON "WalletTopup"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_referralCode_key" ON "Customer"("referralCode");

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_referredById_fkey" FOREIGN KEY ("referredById") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletTopup" ADD CONSTRAINT "WalletTopup_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ledger invariants enforced by the database, not only by the API.
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_cashBalancePaise_nonnegative" CHECK ("cashBalancePaise" >= 0);
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_promoBalancePaise_nonnegative" CHECK ("promoBalancePaise" >= 0);
ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_amountPaise_nonzero" CHECK ("amountPaise" <> 0);
ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_balanceAfterPaise_nonnegative" CHECK ("balanceAfterPaise" >= 0);
ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_remaining_valid" CHECK ("remainingForExpiryPaise" IS NULL OR ("remainingForExpiryPaise" >= 0 AND "remainingForExpiryPaise" <= "amountPaise"));
ALTER TABLE "WalletTopup" ADD CONSTRAINT "WalletTopup_amountPaise_positive" CHECK ("amountPaise" > 0);
ALTER TABLE "WalletTopup" ADD CONSTRAINT "WalletTopup_bonusPaise_nonnegative" CHECK ("bonusPaise" >= 0);
ALTER TABLE "Order" ADD CONSTRAINT "Order_wallet_split_valid" CHECK ("walletCashPaise" >= 0 AND "walletPromoPaise" >= 0 AND "walletPaise" = "walletCashPaise" + "walletPromoPaise");

-- Rollback (manual, in this order; only safe while no wallet money exists — otherwise export the ledger first):
--   ALTER TABLE "Order" DROP CONSTRAINT "Order_wallet_split_valid";
--   ALTER TABLE "Order" DROP COLUMN "walletPaise", DROP COLUMN "walletCashPaise", DROP COLUMN "walletPromoPaise";
--   DROP TABLE "WalletTopup"; DROP TABLE "WalletTransaction"; DROP TABLE "Wallet";
--   ALTER TABLE "Customer" DROP CONSTRAINT "Customer_referredById_fkey"; DROP INDEX "Customer_referralCode_key";
--   ALTER TABLE "Customer" DROP COLUMN "referralCode", DROP COLUMN "referredById";
--   DROP TYPE "WalletTopupStatus"; DROP TYPE "WalletTransactionType"; DROP TYPE "WalletBucket"; DROP TYPE "WalletStatus";
--   and deploy the previous API build.
