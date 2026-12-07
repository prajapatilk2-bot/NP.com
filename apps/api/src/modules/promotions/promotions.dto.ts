import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDate, IsEnum, IsIn, IsInt, IsNotEmpty, IsNumber, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from "class-validator";
import { DiscountType, StackingMode } from "@nutropact/database";
import { PaginationDto } from "../../common/dto/pagination.dto";
import { PROMO_STATUSES, type PromoStatus } from "./common";

const dec = (min: number) => (t: object, k: string) => { Type(() => Number)(t, k); IsNumber({ maxDecimalPlaces: 2 })(t, k); Min(min)(t, k); };
const ids = (max = 500) => (t: object, k: string) => { IsArray()(t, k); ArrayMaxSize(max)(t, k); IsString({ each: true })(t, k); };

export class PromoQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: PROMO_STATUSES }) @IsOptional() @IsIn(PROMO_STATUSES) status?: PromoStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) search?: string;
}

// ── flash sales ─────────────────────────────────────────────────────────────
export class CreateFlashSaleDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @ApiProperty({ enum: DiscountType }) @IsEnum(DiscountType) discountType!: DiscountType;
  @ApiProperty() @dec(0.01) discountValue!: number;
  @ApiProperty() @Type(() => Date) @IsDate() startsAt!: Date;
  @ApiProperty() @Type(() => Date) @IsDate() endsAt!: Date;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional({ type: [String], description: "Empty + empty categoryIds = whole catalogue" }) @IsOptional() @ids() productIds?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @ids(200) categoryIds?: string[];
}
export class UpdateFlashSaleDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(150) name?: string;
  @ApiPropertyOptional({ enum: DiscountType }) @IsOptional() @IsEnum(DiscountType) discountType?: DiscountType;
  @ApiPropertyOptional() @IsOptional() @dec(0.01) discountValue?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @ids() productIds?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @ids(200) categoryIds?: string[];
}

// ── BOGO ────────────────────────────────────────────────────────────────────
export class CreateBogoDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date;
  @ApiProperty({ type: [String] }) @ids() @ArrayMinSize(1) buyProductIds!: string[];
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) @Max(100) buyQuantity!: number;
  @ApiPropertyOptional({ type: [String], description: "Empty = the cheapest unit of the buy products themselves" }) @IsOptional() @ids() getProductIds?: string[];
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) @Max(100) getQuantity!: number;
  @ApiProperty({ enum: DiscountType }) @IsEnum(DiscountType) getDiscountType!: DiscountType;
  @ApiProperty({ description: "100 with PERCENTAGE = free" }) @dec(0.01) getDiscountValue!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) maxUsesPerOrder?: number;
}
export class UpdateBogoDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(150) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date | null;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @ids() @ArrayMinSize(1) buyProductIds?: string[];
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) buyQuantity?: number;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @ids() getProductIds?: string[];
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) getQuantity?: number;
  @ApiPropertyOptional({ enum: DiscountType }) @IsOptional() @IsEnum(DiscountType) getDiscountType?: DiscountType;
  @ApiPropertyOptional() @IsOptional() @dec(0.01) getDiscountValue?: number;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) maxUsesPerOrder?: number | null;
}

// ── bundles ─────────────────────────────────────────────────────────────────
export class BundleItemDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) variantId!: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) @Max(50) quantity!: number;
}
export class CreateBundleDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @ApiPropertyOptional({ description: "Defaults to a slug of the name" }) @IsOptional() @Transform(({ value }) => (typeof value === "string" ? value.trim().toLowerCase() : value)) @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: "slug must be lowercase letters, numbers and dashes" }) @MaxLength(120) slug?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @ApiProperty() @dec(0.01) bundlePrice!: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date;
  @ApiProperty({ type: [BundleItemDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => BundleItemDto) items!: BundleItemDto[];
}
export class UpdateBundleDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(150) name?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === "string" ? value.trim().toLowerCase() : value)) @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) @MaxLength(120) slug?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @ApiPropertyOptional() @IsOptional() @dec(0.01) bundlePrice?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date | null;
  @ApiPropertyOptional({ type: [BundleItemDto] }) @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => BundleItemDto) items?: BundleItemDto[];
}

// ── auto discounts ──────────────────────────────────────────────────────────
export class CreateAutoDiscountDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(-1000) @Max(1000) priority?: number;
  @ApiPropertyOptional({ enum: StackingMode }) @IsOptional() @IsEnum(StackingMode) stackingMode?: StackingMode;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date;
  @ApiProperty({ description: "Array of conditions — ALL must match. See AutoDiscountsService.validateConditions" }) @IsArray() @ArrayMaxSize(20) @IsObject({ each: true }) conditions!: Record<string, unknown>[];
  @ApiProperty({ enum: DiscountType }) @IsEnum(DiscountType) discountType!: DiscountType;
  @ApiProperty() @dec(0.01) discountValue!: number;
  @ApiPropertyOptional() @IsOptional() @dec(0.01) maximumDiscount?: number;
}
export class UpdateAutoDiscountDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(150) name?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(-1000) @Max(1000) priority?: number;
  @ApiPropertyOptional({ enum: StackingMode }) @IsOptional() @IsEnum(StackingMode) stackingMode?: StackingMode;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date | null;
  @ApiPropertyOptional() @IsOptional() @IsArray() @ArrayMaxSize(20) @IsObject({ each: true }) conditions?: Record<string, unknown>[];
  @ApiPropertyOptional({ enum: DiscountType }) @IsOptional() @IsEnum(DiscountType) discountType?: DiscountType;
  @ApiPropertyOptional() @IsOptional() @dec(0.01) discountValue?: number;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @dec(0.01) maximumDiscount?: number | null;
}
