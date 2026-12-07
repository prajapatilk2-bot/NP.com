-- Migration: Add granular section permissions to AdminUser
-- Each section maps to a permission level: "write" | "read" | "none"
-- SUPER_ADMIN always bypasses this — permissions only apply to ADMIN/MANAGER/VIEWER

ALTER TABLE "AdminUser" ADD COLUMN IF NOT EXISTS "permissions" JSONB;
