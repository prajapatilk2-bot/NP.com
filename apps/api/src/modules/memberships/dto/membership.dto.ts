import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsDecimal, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, IsUrl, Matches, MaxLength, Min, MinLength } from "class-validator";
import { PaginationDto } from "../../../common/dto/pagination.dto";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const POSITIVE_INT = /^[1-9][0-9]*$/;

const MEMBERSHIP_BENEFIT_TYPES = ["member_pricing", "free_products", "early_access", "priority_support", "exclusive_discounts"] as const;
type MembershipBenefitType = (typeof MEMBERSHIP_BENEFIT_TYPES)[number];

export const RESERVED_PLAN_SLUGS = [
  "admin", "api", "shop", "cart", "checkout", "account", "memberships", "login",
  "register", "forgot-password", "reset-password", "verify-email", "verify-phone", "track-order",
  "search", "products", "categories", "blog", "sitemap", "robots", "security-policy",
];

// ── Plan DTOs ───────────────────────────────────────────────────────────────

export class BenefitItemDto {
  @ApiProperty({ description: "Benefit type: member_pricing | free_products | early_access | priority_support | exclusive_discounts | custom" })
  @IsString() @IsNotEmpty() type!: string;
  @ApiPropertyOptional({ description: "Benefit value (e.g. 'true', '10%', '30 days')" })
  @IsOptional() @IsString() value?: string;
  @ApiPropertyOptional({ description: "Human-readable label" })
  @IsOptional() @IsString() @MaxLength(100) label?: string;
}

export class CreateMembershipPlanDto {
  @ApiProperty() @Matches(SLUG, { message: "slug must be lowercase letters, numbers and hyphens" }) @MaxLength(120) slug!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name!: string;
  @ApiProperty() @IsDecimal() @Min(0) price!: string; // price in INR, passed as string to avoid float issues
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) durationMonths?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional({ description: "Hex branding color, e.g. #FF6B00" })
  @IsOptional() @IsString() @Matches(HEX_COLOR, { message: "brandingColor must be a hex color like #FF6B00" }) brandingColor?: string;
  @ApiPropertyOptional({ description: "Custom welcome message shown on membership page" })
  @IsOptional() @IsString() @MaxLength(1000) welcomeMessage?: string;
  @ApiPropertyOptional({ description: "Extensible benefits schema" })
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsObject({ each: true }) benefits?: BenefitItemDto[];
  @ApiPropertyOptional({ description: "Custom benefit descriptions keyed by benefit type" })
  @IsOptional() @IsObject() customBenefitDescriptions?: Record<string, string>;
}

export class UpdateMembershipPlanDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsDecimal() @Min(0) price?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) durationMonths?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(HEX_COLOR) brandingColor?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) welcomeMessage?: string;
  @ApiPropertyOptional() @IsOptional() @IsArray() @ArrayMaxSize(50) @IsObject({ each: true }) benefits?: BenefitItemDto[];
  @ApiPropertyOptional() @IsOptional() @IsObject() customBenefitDescriptions?: Record<string, string>;
}

export class PlanQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() search?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

// ── Subscription DTOs ───────────────────────────────────────────────────────

export class CreateSubscriptionDto {
  @ApiProperty() @IsString() @IsNotEmpty() planId!: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() autoRenew?: boolean;
}

export class CancelSubscriptionDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() refund?: boolean;
}

export class SubscriptionQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() customerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() planId?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

// ── Member Product Price DTOs ───────────────────────────────────────────────

export class MemberProductPriceDto {
  @ApiProperty() @IsString() @IsNotEmpty() productId!: string;
  @ApiPropertyOptional({ description: "Member price in INR; null = no member price" })
  @IsOptional() @IsDecimal() @Min(0) memberPrice?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isFreeForMembers?: boolean;
  @ApiPropertyOptional({ description: "Free-for-members start date; null = ongoing" })
  @IsOptional() @Type(() => Date) @IsDate() freeForMembersStartDate?: Date;
  @ApiPropertyOptional({ description: "Free-for-members end date; null = permanent" })
  @IsOptional() @Type(() => Date) @IsDate() freeForMembersEndDate?: Date;
}

export class MemberProductPriceQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isFreeForMembers?: boolean;
}

// ── Response DTOs ───────────────────────────────────────────────────────────

export class MembershipPlanDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() price!: string;
  @ApiProperty() durationMonths!: number;
  @ApiProperty() isActive!: boolean;
  @ApiPropertyOptional() brandingColor?: string | null;
  @ApiPropertyOptional() welcomeMessage?: string | null;
  @ApiProperty() benefits!: any[];
  @ApiProperty() customBenefitDescriptions!: Record<string, string>;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;
  @ApiPropertyOptional() subscriberCount?: number;
}

export class MembershipSubscriptionDto {
  @ApiProperty() id!: string;
  @ApiProperty() customerId!: string;
  @ApiProperty() planId!: string;
  @ApiProperty() startDate!: Date;
  @ApiPropertyOptional() endDate?: Date | null;
  @ApiProperty() isActive!: boolean;
  @ApiProperty() autoRenew!: boolean;
  @ApiProperty() createdAt!: Date;
  @ApiPropertyOptional() customerName?: string | null;
  @ApiPropertyOptional() customerEmail?: string | null;
  @ApiPropertyOptional() planName?: string | null;
}

export class MemberProductPriceResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() productId!: string;
  @ApiPropertyOptional() memberPrice?: string | null;
  @ApiProperty() isFreeForMembers!: boolean;
  @ApiPropertyOptional() freeForMembersStartDate?: Date | null;
  @ApiPropertyOptional() freeForMembersEndDate?: Date | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;
  @ApiPropertyOptional() productName?: string | null;
  @ApiPropertyOptional() productSlug?: string | null;
}

export class MembershipStatsDto {
  @ApiProperty() totalPlans!: number;
  @ApiProperty() activePlans!: number;
  @ApiProperty() totalSubscribers!: number;
  @ApiProperty() activeSubscribers!: number;
  @ApiProperty() monthlyRevenue!: number;
  @ApiProperty() expiringSoon!: number;
}
