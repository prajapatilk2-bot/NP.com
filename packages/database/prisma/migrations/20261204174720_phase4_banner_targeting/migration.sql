-- AlterTable
ALTER TABLE "Banner" ADD COLUMN     "targetSegmentId" TEXT;

-- CreateIndex
CREATE INDEX "Banner_targetSegmentId_idx" ON "Banner"("targetSegmentId");

-- AddForeignKey
ALTER TABLE "Banner" ADD CONSTRAINT "Banner_targetSegmentId_fkey" FOREIGN KEY ("targetSegmentId") REFERENCES "CustomerSegment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
