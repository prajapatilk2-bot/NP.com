import { ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, MaxLength, Max, Min } from "class-validator";
import { SleepingAdStatus, SleepingAdType } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

export const PLACEMENTS = ["homepage", "pdp", "cart", "category", "search", "checkout", "post_purchase"] as const;
const csv = ({ value }: { value: unknown }) => (typeof value === "string" ? value.split(",").map((s) => s.trim()).filter(Boolean) : value);

export class ServingQueryDto {
  @IsIn(PLACEMENTS) placement!: (typeof PLACEMENTS)[number];
  @ApiPropertyOptional() @IsOptional() @Transform(csv) @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) categoryIds?: string[];
  @ApiPropertyOptional() @IsOptional() @Transform(csv) @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) exclude?: string[];
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5) limit?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) cartValue?: number;
}

export class AdEventDto {
  @IsString() @MaxLength(64) adId!: string;
  @IsOptional() @IsString() @MaxLength(40) placement?: string;
}

export class AdminAdsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: SleepingAdStatus }) @IsOptional() @IsEnum(SleepingAdStatus) status?: SleepingAdStatus;
  @ApiPropertyOptional({ enum: SleepingAdType }) @IsOptional() @IsEnum(SleepingAdType) adType?: SleepingAdType;
  @ApiPropertyOptional({ enum: PLACEMENTS }) @IsOptional() @IsIn(PLACEMENTS) placement?: string;
}

export class CreateAdDto {
  @IsString() @MaxLength(120) name!: string;
  @IsOptional() @IsEnum(SleepingAdStatus) status?: SleepingAdStatus;
  @IsOptional() @IsEnum(SleepingAdType) adType?: SleepingAdType;
  @IsOptional() @IsString() @MaxLength(500) imageUrl?: string;
  @IsString() @MaxLength(150) headline!: string;
  @IsOptional() @IsString() @MaxLength(300) subtext?: string;
  @IsOptional() @IsString() @MaxLength(40) ctaText?: string;
  @IsString() @MaxLength(500) ctaUrl!: string;
  @IsOptional() @IsString() @MaxLength(30) backgroundColor?: string;
  @IsOptional() @IsString() @MaxLength(40) badgeText?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsIn(PLACEMENTS, { each: true }) placements?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) targetCategoryIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) targetSegmentIds?: string[];
  @IsOptional() @IsBoolean() targetNewVisitor?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) targetMinOrders?: number | null;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) targetCartMin?: number | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(600) showAfterSeconds?: number;
  @IsOptional() @IsBoolean() exitIntentOnly?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) maxPerSession?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100) priority?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(200) weight?: number;
  @IsOptional() @Type(() => Date) @IsDate() startDate?: Date | null;
  @IsOptional() @Type(() => Date) @IsDate() endDate?: Date | null;
}
export class UpdateAdDto extends PartialType(CreateAdDto) {}
export class AdStatusDto { @IsEnum(SleepingAdStatus) status!: SleepingAdStatus }
