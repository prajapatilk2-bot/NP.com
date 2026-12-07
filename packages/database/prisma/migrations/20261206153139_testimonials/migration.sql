-- CreateEnum
CREATE TYPE "TestimonialType" AS ENUM ('WRITTEN', 'IMAGE', 'VIDEO', 'MIXED');

-- CreateEnum
CREATE TYPE "TestimonialSource" AS ENUM ('MANUAL', 'GOOGLE', 'CSV_IMPORT', 'PRODUCT_REVIEW');

-- CreateEnum
CREATE TYPE "TestimonialStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "Testimonial" (
    "id" TEXT NOT NULL,
    "type" "TestimonialType" NOT NULL DEFAULT 'WRITTEN',
    "source" "TestimonialSource" NOT NULL DEFAULT 'MANUAL',
    "status" "TestimonialStatus" NOT NULL DEFAULT 'PENDING',
    "customerName" TEXT NOT NULL,
    "customerHandle" TEXT,
    "customerLocation" TEXT,
    "customerAvatarUrl" TEXT,
    "rating" INTEGER NOT NULL,
    "title" TEXT,
    "body" TEXT,
    "imageUrls" TEXT[],
    "videoUrl" TEXT,
    "videoThumbnailUrl" TEXT,
    "productId" TEXT,
    "productReviewId" TEXT,
    "sourceId" TEXT,
    "sourceUrl" TEXT,
    "featuredOnHomepage" BOOLEAN NOT NULL DEFAULT false,
    "homepageExpiresAt" TIMESTAMP(3),
    "homepagePriority" INTEGER NOT NULL DEFAULT 0,
    "approvedAt" TIMESTAMP(3),
    "adminNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Testimonial_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Testimonial_productReviewId_key" ON "Testimonial"("productReviewId");

-- CreateIndex
CREATE INDEX "Testimonial_status_featuredOnHomepage_idx" ON "Testimonial"("status", "featuredOnHomepage");

-- CreateIndex
CREATE INDEX "Testimonial_rating_status_idx" ON "Testimonial"("rating", "status");

-- CreateIndex
CREATE INDEX "Testimonial_source_idx" ON "Testimonial"("source");

-- CreateIndex
CREATE INDEX "Testimonial_productId_idx" ON "Testimonial"("productId");

-- CreateIndex
CREATE INDEX "Testimonial_sourceId_idx" ON "Testimonial"("sourceId");

-- CreateIndex
CREATE INDEX "Testimonial_homepageExpiresAt_idx" ON "Testimonial"("homepageExpiresAt");

-- AddForeignKey
ALTER TABLE "Testimonial" ADD CONSTRAINT "Testimonial_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Default settings for the homepage rotation engine (non-secret; existing values are never overwritten)
INSERT INTO "Settings" ("id", "key", "value", "updatedAt") VALUES
  ('tst_' || md5('testimonial.homepage_days'), 'testimonial.homepage_days', '7', NOW()),
  ('tst_' || md5('testimonial.min_rating_to_feature'), 'testimonial.min_rating_to_feature', '4', NOW()),
  ('tst_' || md5('testimonial.max_homepage_count'), 'testimonial.max_homepage_count', '20', NOW())
ON CONFLICT ("key") DO NOTHING;
