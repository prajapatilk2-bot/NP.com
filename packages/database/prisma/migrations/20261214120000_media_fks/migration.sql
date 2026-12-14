-- AlterTable Banner: add optional media FK columns
ALTER TABLE "Banner" ADD COLUMN "imageMediaId" TEXT;
ALTER TABLE "Banner" ADD COLUMN "mobileImageMediaId" TEXT;

-- AlterTable ProductCategory: add optional media FK column
ALTER TABLE "ProductCategory" ADD COLUMN "imageMediaId" TEXT;

-- AlterTable ProductImage: add optional media FK column
ALTER TABLE "ProductImage" ADD COLUMN "mediaId" TEXT;

-- AddForeignKey
ALTER TABLE "Banner" ADD CONSTRAINT "Banner_imageMediaId_fkey" FOREIGN KEY ("imageMediaId") REFERENCES "Media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Banner" ADD CONSTRAINT "Banner_mobileImageMediaId_fkey" FOREIGN KEY ("mobileImageMediaId") REFERENCES "Media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCategory" ADD CONSTRAINT "ProductCategory_imageMediaId_fkey" FOREIGN KEY ("imageMediaId") REFERENCES "Media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductImage" ADD CONSTRAINT "ProductImage_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE SET NULL ON UPDATE CASCADE;
