-- Multi-gateway payments: Payment.provider can now be any of the supported gateways.
ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'CASHFREE';
ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'PAYU';
ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'CCAVENUE';
