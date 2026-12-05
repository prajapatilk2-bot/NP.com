-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "canonicalUrl" TEXT,
ADD COLUMN     "faqItems" JSONB,
ADD COLUMN     "metaKeywords" TEXT,
ADD COLUMN     "ogImage" TEXT;

-- AlterTable
ALTER TABLE "ProductCategory" ADD COLUMN     "faqItems" JSONB,
ADD COLUMN     "ogImage" TEXT;
