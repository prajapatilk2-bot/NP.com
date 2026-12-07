-- Partial COD: token (advance) paid via any gateway, balance due on delivery. Distinct from PAID (nothing is fully paid yet).
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'PARTIAL_COD_TOKEN_PAID';
