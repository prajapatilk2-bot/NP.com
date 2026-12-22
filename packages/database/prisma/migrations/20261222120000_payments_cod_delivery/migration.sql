-- Phase 5: payment methods, COD/partial-COD accounting in paise, delivery charges per zone.
-- Additive except the enum value rename (in-place, instant, keeps every row). See rollback notes at the bottom.

-- 1. "Partially paid": rename the existing value instead of adding a duplicate status.
ALTER TYPE "PaymentStatus" RENAME VALUE 'PARTIAL_COD_TOKEN_PAID' TO 'PARTIALLY_PAID';

-- 2. Payment method codes + config table
CREATE TYPE "PaymentMethodCode" AS ENUM ('ONLINE', 'COD', 'PARTIAL_COD', 'UPI_QR', 'WALLET');

CREATE TABLE "PaymentMethodConfig" (
    "id" TEXT NOT NULL,
    "code" "PaymentMethodCode" NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "iconMediaId" TEXT,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "minOrderPaise" INTEGER,
    "maxOrderPaise" INTEGER,
    "allowedPincodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "blockedPincodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allowedStates" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "blockedStates" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "blockedSegmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "excludedCategoryIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "excludedProductIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "config" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PaymentMethodConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PaymentMethodConfig_code_key" ON "PaymentMethodConfig"("code");
CREATE INDEX "PaymentMethodConfig_isEnabled_sortOrder_idx" ON "PaymentMethodConfig"("isEnabled", "sortOrder");
ALTER TABLE "PaymentMethodConfig" ADD CONSTRAINT "PaymentMethodConfig_iconMediaId_fkey" FOREIGN KEY ("iconMediaId") REFERENCES "Media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. Order: integer-paise fields + pricing snapshot
ALTER TABLE "Order" ADD COLUMN "advanceAmountPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "codAmountPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "codFeePaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "deliverySpeed" TEXT NOT NULL DEFAULT 'STANDARD',
ADD COLUMN "prepaidDiscountPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "pricing" JSONB;

-- 4. ShippingZone: charges, ETA, explicit pincodes/states, COD availability
ALTER TABLE "ShippingZone" ADD COLUMN "codAvailable" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "etaText" TEXT,
ADD COLUMN "expressChargePaise" INTEGER,
ADD COLUMN "expressEtaText" TEXT,
ADD COLUMN "freeAbovePaise" INTEGER,
ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "pincodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "standardChargePaise" INTEGER,
ADD COLUMN "states" TEXT[] DEFAULT ARRAY[]::TEXT[],
ALTER COLUMN "pincodeFrom" DROP NOT NULL,
ALTER COLUMN "pincodeTo" DROP NOT NULL;
CREATE INDEX "ShippingZone_isActive_priority_idx" ON "ShippingZone"("isActive", "priority");

-- 5. Backfill existing orders so courier bookings keep sending the right COD amount from the new column.
UPDATE "Order" SET "codAmountPaise" = ROUND("totalAmount" * 100)::int WHERE "paymentMethod" = 'COD';
UPDATE "Order" o SET "advanceAmountPaise" = ROUND(p."tokenAmount" * 100)::int, "codAmountPaise" = ROUND(p."remainingAmount" * 100)::int
  FROM "PartialCodPayment" p WHERE p."orderId" = o."id" AND o."paymentMethod" = 'PARTIAL_COD';

-- 6. Seed payment methods from the current settings so checkout behaves as before on deploy.
--    NOTE: shipping.cod_extra_charge / cod_min_order_value / cod_max_order_value / cod_unavailable_pincodes were stored but never
--    enforced before this release. They are copied as-is and ARE enforced from now on.
CREATE FUNCTION pg_temp.setting(k TEXT) RETURNS TEXT LANGUAGE sql STABLE AS $$ SELECT "value" FROM "Settings" WHERE "key" = k $$;
CREATE FUNCTION pg_temp.paise(v TEXT) RETURNS INTEGER LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN NULLIF(regexp_replace(COALESCE(v, ''), '[^0-9.]', '', 'g'), '') IS NULL THEN NULL
              ELSE ROUND(regexp_replace(v, '[^0-9.]', '', 'g')::numeric * 100)::int END $$;

INSERT INTO "PaymentMethodConfig" ("id", "code", "label", "description", "isEnabled", "isPrimary", "sortOrder", "minOrderPaise", "maxOrderPaise", "blockedPincodes", "config", "updatedAt")
SELECT 'pm_partial_cod', 'PARTIAL_COD', 'Pay part now, rest on delivery', COALESCE(pg_temp.setting('shipping.partial_cod_label'), 'Pay ₹{amount} now, rest on delivery'),
       COALESCE(pg_temp.setting('shipping.partial_cod_enabled'), 'true') = 'true', false, 0, NULL, NULL, ARRAY[]::TEXT[],
       jsonb_build_object(
         'advanceType', CASE WHEN pg_temp.setting('shipping.partial_cod_type') = 'percentage' THEN 'PERCENT' ELSE 'FLAT' END,
         'advanceFlatPaise', COALESCE(pg_temp.paise(pg_temp.setting('shipping.partial_cod_fixed_amount')), 9900),
         'advancePercentBp', COALESCE(ROUND(NULLIF(regexp_replace(COALESCE(pg_temp.setting('shipping.partial_cod_percentage'), ''), '[^0-9.]', '', 'g'), '')::numeric * 100)::int, 1000),
         'rounding', 'NONE', 'applyCodFee', false, 'refundAdvanceOnCancel', 'REFUND', 'refundAdvanceOnRto', 'FORFEIT'),
       CURRENT_TIMESTAMP;

INSERT INTO "PaymentMethodConfig" ("id", "code", "label", "description", "isEnabled", "isPrimary", "sortOrder", "minOrderPaise", "maxOrderPaise", "blockedPincodes", "config", "updatedAt")
SELECT 'pm_cod', 'COD', 'Cash on delivery', 'Pay in cash or UPI when your order arrives',
       COALESCE(pg_temp.setting('shipping.cod_enabled'), 'true') <> 'false' AND COALESCE(pg_temp.setting('payment.cod_enabled'), 'true') <> 'false',
       false, 1,
       NULLIF(pg_temp.paise(pg_temp.setting('shipping.cod_min_order_value')), 0), NULLIF(pg_temp.paise(pg_temp.setting('shipping.cod_max_order_value')), 0),
       COALESCE((SELECT array_agg(p) FROM regexp_split_to_table(COALESCE(pg_temp.setting('shipping.cod_unavailable_pincodes'), ''), '[^0-9]+') AS p WHERE p ~ '^[0-9]{6}$'), ARRAY[]::TEXT[]),
       jsonb_build_object(
         'feeType', 'FLAT', 'feeFlatPaise', COALESCE(pg_temp.paise(pg_temp.setting('shipping.cod_extra_charge')), 0), 'feePercentBp', 0,
         'feeMinPaise', NULL, 'feeMaxPaise', NULL, 'dailyCapPerCustomer', NULL,
         'feeLabel', COALESCE(NULLIF(pg_temp.setting('shipping.cod_extra_charge_label'), ''), 'COD handling fee')),
       CURRENT_TIMESTAMP;

INSERT INTO "PaymentMethodConfig" ("id", "code", "label", "description", "isEnabled", "isPrimary", "sortOrder", "config", "updatedAt") VALUES
  ('pm_online', 'ONLINE', 'Pay online', 'UPI, cards, netbanking and wallets', true, false, 2,
   '{"prepaidDiscountType":"NONE","prepaidDiscountPercentBp":0,"prepaidDiscountFlatPaise":0,"prepaidDiscountMaxPaise":null}'::jsonb, CURRENT_TIMESTAMP),
  ('pm_upi_qr', 'UPI_QR', 'UPI QR', 'Scan and pay with any UPI app', false, false, 3, '{}'::jsonb, CURRENT_TIMESTAMP),
  ('pm_wallet', 'WALLET', 'NutroPact Cash', 'Pay with your wallet balance', false, false, 4, '{}'::jsonb, CURRENT_TIMESTAMP);

-- Primary: partial COD when it was the preselected option before (enabled), otherwise online.
UPDATE "PaymentMethodConfig" SET "isPrimary" = true
 WHERE "code" = (CASE WHEN (SELECT "isEnabled" FROM "PaymentMethodConfig" WHERE "code" = 'PARTIAL_COD') THEN 'PARTIAL_COD' ELSE 'ONLINE' END)::"PaymentMethodCode";

-- 7. Delivery rule, seeded from shipping.flat_rate / shipping.free_above (rupees) into paise.
INSERT INTO "Settings" ("id", "key", "value", "updatedAt")
SELECT 'set_delivery_config', 'delivery.config', jsonb_build_object(
  'mode', CASE WHEN pg_temp.paise(pg_temp.setting('shipping.free_above')) IS NOT NULL THEN 'FREE_ABOVE'
               WHEN COALESCE(pg_temp.paise(pg_temp.setting('shipping.flat_rate')), 0) > 0 THEN 'FLAT' ELSE 'FREE' END,
  'flatPaise', COALESCE(pg_temp.paise(pg_temp.setting('shipping.flat_rate')), 0),
  'freeAbovePaise', pg_temp.paise(pg_temp.setting('shipping.free_above')),
  'weightSlabs', '[]'::jsonb,
  'useZones', false,
  'express', jsonb_build_object('enabled', false, 'extraPaise', 0, 'etaText', 'Express delivery'),
  'defaultEtaText', 'Delivered in 3-5 days')::text, CURRENT_TIMESTAMP
ON CONFLICT ("key") DO NOTHING;

-- Rollback (manual, in this order):
--   DELETE FROM "Settings" WHERE "key" = 'delivery.config';
--   DROP TABLE "PaymentMethodConfig"; DROP TYPE "PaymentMethodCode";
--   ALTER TABLE "Order" DROP COLUMN "advanceAmountPaise", DROP COLUMN "codAmountPaise", DROP COLUMN "codFeePaise",
--     DROP COLUMN "deliverySpeed", DROP COLUMN "prepaidDiscountPaise", DROP COLUMN "pricing";
--   DROP INDEX "ShippingZone_isActive_priority_idx";
--   ALTER TABLE "ShippingZone" DROP COLUMN "codAvailable", DROP COLUMN "etaText", DROP COLUMN "expressChargePaise", DROP COLUMN "expressEtaText",
--     DROP COLUMN "freeAbovePaise", DROP COLUMN "isActive", DROP COLUMN "pincodes", DROP COLUMN "priority", DROP COLUMN "standardChargePaise", DROP COLUMN "states";
--   (pincodeFrom/pincodeTo: only restore NOT NULL if no zone was saved without a range)
--   ALTER TYPE "PaymentStatus" RENAME VALUE 'PARTIALLY_PAID' TO 'PARTIAL_COD_TOKEN_PAID';   -- and deploy the previous API build
