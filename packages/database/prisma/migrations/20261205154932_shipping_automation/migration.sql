-- CreateEnum
CREATE TYPE "ShippingProviderType" AS ENUM ('SHIPROCKET', 'DELHIVERY', 'CUSTOM');

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('PENDING_VERIFICATION', 'VERIFIED', 'PICKUP_SCHEDULED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'NDR', 'RTO_INITIATED', 'RTO_DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NdrStatus" AS ENUM ('OPEN', 'REATTEMPT_REQUESTED', 'RESOLVED', 'RTO');

-- CreateEnum
CREATE TYPE "CodConfirmationStatus" AS ENUM ('SENT', 'CONFIRMED', 'REJECTED', 'EXPIRED', 'NOT_REQUIRED');

-- CreateEnum
CREATE TYPE "ShippingZoneType" AS ENUM ('METRO', 'TIER2', 'TIER3', 'REST');

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "paymentMethod" TEXT NOT NULL DEFAULT 'PREPAID';

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "heightCm" DOUBLE PRECISION,
ADD COLUMN     "lengthCm" DOUBLE PRECISION,
ADD COLUMN     "weightGrams" DOUBLE PRECISION,
ADD COLUMN     "widthCm" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "PackagingMaterial" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lengthCm" DOUBLE PRECISION NOT NULL,
    "widthCm" DOUBLE PRECISION NOT NULL,
    "heightCm" DOUBLE PRECISION NOT NULL,
    "weightGrams" DOUBLE PRECISION NOT NULL,
    "maxWeightGrams" DOUBLE PRECISION NOT NULL,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "reorderLevel" INTEGER NOT NULL DEFAULT 10,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "costPrice" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PackagingMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShippingProvider" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ShippingProviderType" NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShippingProvider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShippingZone" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "zoneType" "ShippingZoneType" NOT NULL,
    "pincodeFrom" TEXT NOT NULL,
    "pincodeTo" TEXT NOT NULL,
    "maxDeliveryDays" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShippingZone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shipment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "providerId" TEXT,
    "packagingId" TEXT,
    "awb" TEXT,
    "courierName" TEXT,
    "courierCode" TEXT,
    "providerShipmentId" TEXT,
    "labelUrl" TEXT,
    "invoiceUrl" TEXT,
    "trackingUrl" TEXT,
    "totalWeightGrams" DOUBLE PRECISION,
    "declaredValue" DOUBLE PRECISION,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "needsManualPackaging" BOOLEAN NOT NULL DEFAULT false,
    "verifiedAt" TIMESTAMP(3),
    "verifiedBy" TEXT,
    "handedToCourierAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "restockedAt" TIMESTAMP(3),
    "estimatedDeliveryDate" TIMESTAMP(3),
    "providerResponse" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentTracking" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "location" TEXT,
    "description" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL,
    "notifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShipmentTracking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NdrRecord" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "status" "NdrStatus" NOT NULL DEFAULT 'OPEN',
    "customerNotifiedAt" TIMESTAMP(3),
    "reattemptRequestedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NdrRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CodConfirmation" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "status" "CodConfirmationStatus" NOT NULL DEFAULT 'SENT',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CodConfirmation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartialCodPayment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "tokenAmount" DOUBLE PRECISION NOT NULL,
    "remainingAmount" DOUBLE PRECISION NOT NULL,
    "razorpayOrderId" TEXT,
    "razorpayPaymentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartialCodPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PackagingMaterial_isActive_idx" ON "PackagingMaterial"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ShippingProvider_name_key" ON "ShippingProvider"("name");

-- CreateIndex
CREATE INDEX "ShippingProvider_isEnabled_idx" ON "ShippingProvider"("isEnabled");

-- CreateIndex
CREATE INDEX "ShippingZone_pincodeFrom_pincodeTo_idx" ON "ShippingZone"("pincodeFrom", "pincodeTo");

-- CreateIndex
CREATE UNIQUE INDEX "Shipment_orderId_key" ON "Shipment"("orderId");

-- CreateIndex
CREATE INDEX "Shipment_status_idx" ON "Shipment"("status");

-- CreateIndex
CREATE INDEX "Shipment_awb_idx" ON "Shipment"("awb");

-- CreateIndex
CREATE INDEX "Shipment_createdAt_idx" ON "Shipment"("createdAt");

-- CreateIndex
CREATE INDEX "ShipmentTracking_shipmentId_idx" ON "ShipmentTracking"("shipmentId");

-- CreateIndex
CREATE INDEX "ShipmentTracking_timestamp_idx" ON "ShipmentTracking"("timestamp");

-- CreateIndex
CREATE INDEX "NdrRecord_status_idx" ON "NdrRecord"("status");

-- CreateIndex
CREATE INDEX "NdrRecord_shipmentId_idx" ON "NdrRecord"("shipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "CodConfirmation_orderId_key" ON "CodConfirmation"("orderId");

-- CreateIndex
CREATE INDEX "CodConfirmation_status_idx" ON "CodConfirmation"("status");

-- CreateIndex
CREATE INDEX "CodConfirmation_expiresAt_idx" ON "CodConfirmation"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "PartialCodPayment_orderId_key" ON "PartialCodPayment"("orderId");

-- CreateIndex
CREATE INDEX "PartialCodPayment_status_idx" ON "PartialCodPayment"("status");

-- CreateIndex
CREATE INDEX "PartialCodPayment_razorpayPaymentId_idx" ON "PartialCodPayment"("razorpayPaymentId");

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "ShippingProvider"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_packagingId_fkey" FOREIGN KEY ("packagingId") REFERENCES "PackagingMaterial"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentTracking" ADD CONSTRAINT "ShipmentTracking_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NdrRecord" ADD CONSTRAINT "NdrRecord_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodConfirmation" ADD CONSTRAINT "CodConfirmation_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartialCodPayment" ADD CONSTRAINT "PartialCodPayment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
