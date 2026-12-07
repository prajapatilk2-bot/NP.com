import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsBoolean, IsEmail, IsEnum, IsObject, IsOptional, IsString, MinLength, ValidateNested } from "class-validator";
import { Transform, Type } from "class-transformer";
import { AdminRole } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

// ── Permission levels ──────────────────────────────────────────────────────────

export type PermissionLevel = "write" | "read" | "none";

/** All sections that have permission gates in the admin panel. */
export const ADMIN_SECTIONS = [
  "dashboard",
  "products",
  "categories",
  "inventory",
  "orders",
  "customers",
  "coupons",
  "shipping",
  "segments",
  "advertising",
  "automation",
  "cms",
  "analytics",
  "reviews",
  "blog",
  "seo",
  "testimonials",
  "integrations",
  "settings",
  "audit_logs",
] as const;

export type AdminSection = (typeof ADMIN_SECTIONS)[number];

/** Default permissions by role (applied when user.permissions is null). */
export const ROLE_DEFAULTS: Record<AdminRole, PermissionLevel> = {
  SUPER_ADMIN: "write",
  ADMIN: "write",
  MANAGER: "write",
  VIEWER: "read",
};

/** Sections the MANAGER role cannot write to by default. */
const MANAGER_READ_ONLY: AdminSection[] = ["integrations", "settings", "audit_logs"];

/**
 * Resolve effective permissions for a user.
 * SUPER_ADMIN always gets write on all sections.
 * Custom permissions (from the permissions JSON) override role defaults per-section.
 */
export function resolvePermissions(
  role: AdminRole,
  customPermissions?: Record<string, string> | null,
): Record<AdminSection, PermissionLevel> {
  const result = {} as Record<AdminSection, PermissionLevel>;

  for (const section of ADMIN_SECTIONS) {
    if (role === "SUPER_ADMIN") {
      result[section] = "write";
      continue;
    }

    // Check custom overrides first
    if (customPermissions && section in customPermissions) {
      result[section] = customPermissions[section] as PermissionLevel;
      continue;
    }

    // Fall back to role defaults
    if (role === "MANAGER" && MANAGER_READ_ONLY.includes(section)) {
      result[section] = "read";
    } else {
      result[section] = ROLE_DEFAULTS[role];
    }
  }

  return result;
}

// ── DTOs ──────────────────────────────────────────────────────────────────────

export class CreateAdminUserDto {
  @ApiProperty({ example: "jane@nutropact.com" })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: "SecurePass123!" })
  @IsString()
  @MinLength(8, { message: "Password must be at least 8 characters" })
  password!: string;

  @ApiProperty({ example: "Jane" })
  @IsString()
  @MinLength(1)
  firstName!: string;

  @ApiProperty({ example: "Doe" })
  @IsString()
  @MinLength(1)
  lastName!: string;

  @ApiProperty({ enum: AdminRole, default: AdminRole.VIEWER })
  @IsEnum(AdminRole)
  role!: AdminRole;

  @ApiPropertyOptional({
    description: "Granular section permissions. Keys: dashboard, products, categories, inventory, orders, customers, coupons, shipping, segments, advertising, automation, cms, analytics, reviews, blog, seo, testimonials, integrations, settings, audit_logs. Values: write | read | none",
    example: { products: "write", orders: "read", integrations: "none" },
  })
  @IsOptional()
  @IsObject()
  permissions?: Record<string, PermissionLevel>;
}

export class UpdateAdminUserDto {
  @ApiPropertyOptional({ example: "Jane" })
  @IsOptional()
  @IsString()
  @MinLength(1)
  firstName?: string;

  @ApiPropertyOptional({ example: "Doe" })
  @IsOptional()
  @IsString()
  @MinLength(1)
  lastName?: string;

  @ApiPropertyOptional({ enum: AdminRole })
  @IsOptional()
  @IsEnum(AdminRole)
  role?: AdminRole;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    description: "Granular section permissions. Pass null to reset to role defaults.",
    nullable: true,
  })
  @IsOptional()
  permissions?: Record<string, PermissionLevel> | null;

  @ApiPropertyOptional({ description: "If provided, sets a new password for the user" })
  @IsOptional()
  @IsString()
  @MinLength(8)
  password?: string;
}

export class AdminUserQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: AdminRole })
  @IsOptional()
  @IsEnum(AdminRole)
  role?: AdminRole;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Transform(({ value }: { value: string }) => value?.trim())
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }: { value: unknown }) => value === "true" || value === true)
  isActive?: boolean;
}
