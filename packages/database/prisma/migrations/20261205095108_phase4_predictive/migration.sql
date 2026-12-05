-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "churnScore" DOUBLE PRECISION,
ADD COLUMN     "predictedLtv" DOUBLE PRECISION,
ADD COLUMN     "predictiveComputedAt" TIMESTAMP(3),
ADD COLUMN     "rfmFrequency" INTEGER,
ADD COLUMN     "rfmMonetary" DOUBLE PRECISION,
ADD COLUMN     "rfmRecency" INTEGER,
ADD COLUMN     "rfmSegment" TEXT;

-- AlterTable
ALTER TABLE "CustomerSegment" ADD COLUMN     "isAutoManaged" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Customer_rfmSegment_idx" ON "Customer"("rfmSegment");
